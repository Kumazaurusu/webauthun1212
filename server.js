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
  cookie: { maxAge: 60 * 60 * 24 * 1000 } // 1日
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
  password: '',
  database: 'attendance_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// --------------------
// HTMLルート
// --------------------
app.get('/login.html', (req, res) => res.sendFile(path.join(__dirname, 'public/login.html')));
app.get('/regist.html', (req, res) => res.sendFile(path.join(__dirname, 'public/regist.html')));
app.get('/index.html', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));

// --------------------
// WebAuthn登録チャレンジ
// --------------------
app.post('/api/webauthn/regist-challenge', async (req, res) => {
  try {
    const { user_name } = req.body;
    if (!user_name) return res.status(400).json({ error: 'ユーザー名が必要です' });

    const challenge = base64url(crypto.randomBytes(32));
    req.session.challenge = challenge;

    const publicKey = {
      challenge,
      rp: {
        name: "出席管理システム",
        id: "nonvitrified-travis-unincensed.ngrok-free.dev" // ← あなたのngrokドメインに合わせて変更
      },
      user: {
        id: base64url.encode(Buffer.from(user_name)),
        name: user_name,
        displayName: user_name
      },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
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
// WebAuthn登録検証（成功時のみDB登録）
// --------------------
app.post('/api/webauthn/regist-verify', async (req, res) => {
  const { user_name, password, credential } = req.body;
  if (!user_name || !password || !credential) {
    return res.status(400).json({ error: '不正なリクエスト' });
  }

  try {
    const clientDataJSON = Buffer.from(credential.response.clientDataJSON, 'base64').toString();
    const clientData = JSON.parse(clientDataJSON);

    // チャレンジ検証
    const normalizeBase64Url = str => str.replace(/_/g, "/").replace(/-/g, "+").replace(/=+$/, "");
    if (normalizeBase64Url(clientData.challenge) !== normalizeBase64Url(req.session.challenge)) {
      return res.json({ success: false, error: 'チャレンジ不一致' });
    }

    // 生体認証が正常に完了していなければ中止
    if (!credential.response?.attestationObject || !credential.rawId) {
      return res.json({ success: false, error: '認証データ不完全' });
    }

    // 正常なら登録
    const hashedPassword = await bcrypt.hash(password, 10);
    const credentialIdBuffer = Buffer.from(credential.rawId, 'base64');

    await db.execute(
      `INSERT INTO users (user_name, password, role, bio_enabled, webauthn_credential_id)
       VALUES (?, ?, 'student', 1, ?)`,
      [user_name, hashedPassword, credentialIdBuffer]
    );

    console.log(`✅ ${user_name} の WebAuthn登録＆ユーザー作成完了`);
    res.json({ success: true });

  } catch (e) {
    console.error('❌ /api/webauthn/regist-verify エラー:', e);
    res.status(500).json({ success: false, error: 'サーバーエラー' });
  }
});

// --------------------
// WebAuthn認証チャレンジ（ログイン）
// --------------------
app.post('/webauthn/auth/challenge', async (req, res) => {
  try {
    const { user_name } = req.body;
    if (!user_name) return res.status(400).json({ error: 'ユーザー名が必要です' });

    const [rows] = await db.query(
      'SELECT webauthn_credential_id FROM users WHERE user_name=? AND bio_enabled=1',
      [user_name]
    );

    if (rows.length === 0) {
      return res.status(400).json({ error: '該当ユーザーの認証データが見つかりません' });
    }

    const user = rows[0];
    const challenge = base64url(crypto.randomBytes(32));
    req.session.challenge = challenge;

    const publicKey = {
      challenge,
      timeout: 60000,
      rpId: 'nonvitrified-travis-unincensed.ngrok-free.dev',
      allowCredentials: [{
        type: 'public-key',
        id: base64url.encode(user.webauthn_credential_id)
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
// WebAuthn認証検証
// --------------------
app.post('/webauthn/auth/verify', async (req, res) => {
  const credential = req.body;
  if (!credential) return res.status(400).json({ error: '不正なリクエスト' });

  try {
    const clientDataJSON = Buffer.from(credential.response.clientDataJSON, 'base64').toString();
    const clientData = JSON.parse(clientDataJSON);

    const normalizeBase64Url = str => str.replace(/_/g, "/").replace(/-/g, "+").replace(/=+$/, "");
    if (normalizeBase64Url(clientData.challenge) !== normalizeBase64Url(req.session.challenge)) {
      return res.json({ success: false, error: 'チャレンジ不一致' });
    }

    const credentialIdBuffer = Buffer.from(credential.rawId, 'base64');
    const [rows] = await db.query(
      'SELECT * FROM users WHERE webauthn_credential_id = ? AND bio_enabled=1',
      [credentialIdBuffer]
    );

    if (rows.length === 0) return res.json({ success: false, error: '認証ユーザーなし' });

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
// サーバー起動
// --------------------
app.listen(port, () => console.log(`🚀 サーバ起動: http://localhost:${port}`));