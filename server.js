// server.js
import express from 'express';
import session from 'express-session';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcrypt';
import mysql from 'mysql2/promise';
import base64url from 'base64url';
import crypto from 'crypto';

const app = express();
const port = 3000;

// __dirname 設定
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// POST データ対応
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// セッション設定
app.use(session({
  secret: 'your-secret-key',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 60*60*24*1000 } // 1日
}));

// 静的ファイル
app.use('/css', express.static(path.join(__dirname, 'public/css')));
app.use('/js', express.static(path.join(__dirname, 'public/js')));

// --------------------
// DB接続
// --------------------
export const db = await mysql.createPool({
  host: 'localhost',
  user: 'root',
  password: '',  // MySQLパスワード
  database: 'attendance_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// --------------------
// 認証ミドルウェア
// --------------------
function authMiddleware(req, res, next){
  if(req.session.userId){
    next();
  } else {
    res.redirect('/login.html');
  }
}

// --------------------
// HTMLルート
// --------------------
app.get('/login.html', (req, res) => res.sendFile(path.join(__dirname, 'public/login.html')));
app.get('/regist.html', (req, res) => res.sendFile(path.join(__dirname, 'public/regist.html')));
app.get('/index.html', authMiddleware, (req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));
app.get('/nfc.html', authMiddleware, (req, res) => res.sendFile(path.join(__dirname, 'public/nfc.html')));
app.get('/qr.html', authMiddleware, (req, res) => res.sendFile(path.join(__dirname, 'public/qr.html')));

// --------------------
// セッション情報
// --------------------
app.get('/api/session', (req, res) => {
  if(req.session.userId){
    res.json({ user_name: req.session.userName, role: req.session.role });
  } else res.json({});
});

// --------------------
// WebAuthn登録チャレンジ
// --------------------
app.post('/api/webauthn/regist-challenge', async (req, res) => {
  try {
    const { user_name } = req.body;
    if (!user_name) {
      return res.status(400).json({ error: 'ユーザー名が必要です' });
    }

    // DBからユーザーID取得
    const [rows] = await db.query('SELECT user_id FROM users WHERE user_name = ?', [user_name]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'ユーザーが見つかりません' });
    }
    const userId = rows[0].user_id.toString();

    // チャレンジ生成
    const challenge = base64url(crypto.randomBytes(32));
    req.session.challenge = challenge;

    // WebAuthnのPublicKeyCredentialCreationOptions作成
    const publicKey = {
      challenge,
      rp: { name: "出席管理システム", id: "nonvitrified-travis-unincensed.ngrok-free.dev" },
      user: {
        id: base64url.encode(Buffer.from(userId)),
        name: user_name,
        displayName: user_name
      },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // ES256
      timeout: 60000,
      attestation: "direct",
      authenticatorSelection: {
        userVerification: "preferred"
      }
    };

    console.log(`✅ WebAuthn登録チャレンジ発行: ${challenge} for ${user_name}`);
    res.json(publicKey);

  } catch (e) {
    console.error('❌ /api/webauthn/regist-challenge エラー:', e);
    res.status(500).json({ error: 'サーバーエラー' });
  }
});

// --------------------
// WebAuthn認証チャレンジ
// --------------------
app.post('/webauthn/auth/challenge', async (req, res) => {
  try {
    const { user_name } = req.body;
    if (!user_name) {
      return res.status(400).json({ error: 'ユーザー名が必要です' });
    }

    const [rows] = await db.query(
      'SELECT webauthn_credential_id FROM users WHERE user_name=? AND bio_enabled=1 AND webauthn_credential_id IS NOT NULL',
      [user_name]
    );

    if (rows.length === 0) {
      return res.status(400).json({ error: '該当ユーザーの認証データが見つかりません' });
    }

    const user = rows[0];

    const challenge = base64url(crypto.randomBytes(32));
    req.session.challenge = challenge;

    //Buffer → base64url文字列に変換して返す！
    const publicKey = {
      challenge,
      timeout: 60000,
      rpId: 'nonvitrified-travis-unincensed.ngrok-free.dev',
      allowCredentials: [{
        type: 'public-key',
        id: base64url.encode(user.webauthn_credential_id) // ←ここ修正！！
      }],
      userVerification: 'preferred'
    };

    console.log(`✅ WebAuthn challenge発行: ${challenge} for ${user_name}`);
    res.json(publicKey);
  } catch (e) {
    console.error('❌ /webauthn/auth/challenge エラー:', e);
    res.status(500).json({ error: 'サーバーエラー' });
  }
});

// --------------------
// WebAuthn登録検証
// --------------------
app.post('/api/webauthn/regist-verify', async (req, res) => {
  const { user_name, credential } = req.body;
  if (!user_name || !credential) {
    return res.status(400).json({ error: '不正なリクエスト' });
  }

  try {
    const clientData = JSON.parse(Buffer.from(credential.response.clientDataJSON, 'base64').toString());

    function normalizeBase64Url(str = "") {
      return str.replace(/_/g, "/").replace(/-/g, "+").replace(/=+$/, "");
    }
    
    // 比較前に正規化して比較
    if (normalizeBase64Url(clientData.challenge) !== normalizeBase64Url(req.session.challenge)) {
      return res.json({ success: false, error: 'チャレンジ不一致' });
    }

    // credential ID を base64 → Buffer に変換
    const credentialIdBuffer = Buffer.from(credential.rawId, 'base64');

    // DB に保存
    await db.execute(
      'UPDATE users SET bio_enabled=1, webauthn_credential_id=? WHERE user_name=?',
      [credentialIdBuffer, user_name]
    );

    console.log(`✅ ${user_name} の WebAuthn登録完了`);
    res.json({ success: true });
  } catch (e) {
    console.error('❌ /api/webauthn/regist-verify エラー:', e);
    res.json({ success: false, error: 'サーバーエラー' });
  }
});

// --------------------
// WebAuthn認証検証
// --------------------
app.post('/webauthn/auth/verify', async (req, res) => {
  const credential = req.body;
  if (!credential) return res.status(400).json({ error: '不正なリクエスト' });

  try {
    const clientDataJSON = Buffer.from(credential.response.clientDataJSON, 'base64').toString();
    const clientData = JSON.parse(clientDataJSON);

    if (clientData.challenge !== req.session.challenge) {
      return res.json({ success: false, error: 'チャレンジ不一致' });
    }

    // credential ID に一致するユーザーを取得
    const credentialIdBuffer = Buffer.from(credential.rawId, 'base64');
    const [rows] = await db.query(
      'SELECT * FROM users WHERE webauthn_credential_id = ? AND bio_enabled=1',
      [credentialIdBuffer]
    );

    if (rows.length === 0) {
      return res.json({ success: false, error: '認証ユーザーなし' });
    }

    const user = rows[0];
    req.session.userId = user.user_id;
    req.session.userName = user.user_name;
    req.session.role = user.role;

    console.log(`✅ ${user.user_name} ログイン成功`);
    res.json({ success: true });
  } catch (e) {
    console.error('❌ /webauthn/auth/verify エラー:', e);
    res.status(500).json({ success: false, error: 'サーバーエラー' });
  }
});

// --------------------
// ユーザー登録
// --------------------
app.post('/regist', async (req, res) => {
  const { user_name, password } = req.body || {};
  if(!user_name || !password) {
    return res.status(400).json({ error: 'ユーザー名とパスワードは必須です' });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const [result] = await db.execute(
      'INSERT INTO users (user_name, password, role) VALUES (?, ?, ?)',
      [user_name, hashedPassword, 'student']
    );

    // 自動ログイン
    req.session.userId = result.insertId;
    req.session.userName = user_name;
    req.session.role = 'student';

    res.json({ success: true });
  } catch(err){
    console.error(err);
    if(err.code === 'ER_DUP_ENTRY'){
      return res.status(409).json({ error: 'このユーザー名は既に存在します' });
    }
    res.status(500).json({ error: '登録中にエラーが発生しました' });
  }
});

// --------------------
// ログアウト
// --------------------
app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login.html'));
});

// --------------------
// 出席登録API
// --------------------
app.post('/api/attendance', authMiddleware, async (req, res) => {
  const { user_id, group_id, method, status } = req.body;
  if (!user_id || !group_id || !method || !status) return res.status(400).json({ error: '必須パラメータが足りません' });

  try {
    const [result] = await db.execute(
      `INSERT INTO attendance (user_id, group_id, date, timestamp, method, status)
       VALUES (?, ?, CURDATE(), NOW(), ?, ?)`,
      [user_id, group_id, method, status]
    );
    res.json({ message: '出席を記録しました', attendance_id: result.insertId });
  } catch(err){
    console.error('出席登録エラー:', err);
    res.status(500).json({ error: 'DBエラー' });
  }
});

// --------------------
// サーバー起動
// --------------------
app.listen(port, () => console.log(`🚀 サーバ起動: http://localhost:${port}`));