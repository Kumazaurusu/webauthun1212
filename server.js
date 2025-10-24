// server.js
import express from 'express';
import session from 'express-session';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcrypt';
import { db } from './db.js'; // MySQL接続モジュール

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

// 静的ファイル（CSS, JS, 画像のみ）
app.use('/css', express.static(path.join(__dirname, 'public/css')));
app.use('/js', express.static(path.join(__dirname, 'public/js')));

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
// HTML 配信ルート
// --------------------
app.get('/login.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/login.html'));
});

app.get('/regist.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/regist.html'));
});

//authMiddlewareでリダイレクトチェック
app.get('/index.html', authMiddleware, (req, res) => {
  res.sendFile(path.join(__dirname, 'public/index.html'));
});

app.get('/nfc.html', authMiddleware, (req, res) => {
  res.sendFile(path.join(__dirname, 'public/nfc.html'));
});

app.get('/qr.html', authMiddleware, (req, res) => {
  res.sendFile(path.join(__dirname, 'public/qr.html'));
});

// --------------------
// セッション情報取得（フロント用）
// --------------------
app.get('/api/session', (req, res) => {
  if(req.session.userId){
    res.json({ user_name: req.session.userName, role: req.session.role });
  } else {
    res.json({});
  }
});

// --------------------
// ユーザー登録
// --------------------
app.post('/regist', async (req, res) => {
  const { user_name, password } = req.body || {};
  if(!user_name || !password) return res.send('必須項目が足りません');

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const sql = 'INSERT INTO users (user_name, password, role) VALUES (?, ?, ?)';
    db.execute(sql, [user_name, hashedPassword, 'student'], (err, result) => {
      if(err){
        console.error(err);
        return res.send('登録に失敗しました（重複の可能性あり）');
      }
      res.redirect('/login.html');
    });
  } catch(err){
    console.error(err);
    res.send('登録中にエラーが発生しました');
  }
});

// --------------------
// ログイン
// --------------------
app.post('/login', (req, res) => {
  const { user_name, password } = req.body || {};
  if(!user_name || !password) return res.redirect('/login.html?error=1');

  const sql = 'SELECT * FROM users WHERE user_name = ? LIMIT 1';
  db.execute(sql, [user_name], async (err, results) => {
    if(err || results.length === 0) return res.redirect('/login.html?error=1');

    const user = results[0];
    const match = await bcrypt.compare(password, user.password);
    if(match){
      req.session.userId = user.user_id;
      req.session.userName = user.user_name;
      req.session.role = user.role;
      res.redirect('/index.html');
    } else {
      res.redirect('/login.html?error=1');
    }
  });
});

// --------------------
// ログアウト
// --------------------
app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login.html');
  });
});

// --------------------
// 出席登録API
// --------------------
app.post('/api/attendance', authMiddleware, (req, res) => {
  const { user_id, group_id, method, status } = req.body;
  if (!user_id || !group_id || !method || !status) {
    return res.status(400).json({ error: '必須パラメータが足りません' });
  }

  const sql = `
    INSERT INTO attendance (user_id, group_id, date, timestamp, method, status)
    VALUES (?, ?, CURDATE(), NOW(), ?, ?)
  `;

  db.query(sql, [user_id, group_id, method, status], (err, result) => {
    if (err) {
      console.error('出席登録エラー:', err);
      return res.status(500).json({ error: 'DBエラー' });
    }
    res.json({ message: '出席を記録しました', attendance_id: result.insertId });
  });
});

// --------------------
// サーバー起動
// --------------------
app.listen(port, () => {
  console.log(`🚀 Server running: http://localhost:${port}`);
});
