// routes/auth.js
import express from 'express';
import bcrypt from 'bcrypt';
import { db } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// ログイン
router.post('/login', async (req, res) => {
  const { user_name, password } = req.body;
  const [rows] = await db.query("SELECT * FROM users WHERE user_name=?", [user_name]);
  if (!rows.length) return res.json({ error: "ユーザーが存在しません" });

  const user = rows[0];
  const match = await bcrypt.compare(password, user.password);
  if (!match) return res.json({ error: "ユーザー名またはパスワードが違います" });

  req.session.userId = user.user_id;
  req.session.userName = user.user_name;
  req.session.role = user.role;

  if (user.role === 'admin')
    return res.json({ next: "admin", redirect: "/regist.html" });
  if (user.bio_enabled === 0)
    return res.json({ next: "regist", redirect: "/webauthn_regist.html" });
  res.json({ next: "authenticate", redirect: "/webauthn_auth.html" });
});

// ログアウト
router.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login.html'));
});

// セッション情報取得
router.get('/api/session', (req, res) => {
  if (req.session.userId)
    res.json({ user_name: req.session.userName, role: req.session.role });
  else res.json({});
});

// indexなど保護ページ
router.get('/index.html', authMiddleware, (req, res) => {
  res.sendFile('index.html', { root: 'public' });
});

export default router;