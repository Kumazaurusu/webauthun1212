// routes/auth.js
import express from 'express';
import bcrypt from 'bcrypt';
import path from 'path';
import { fileURLToPath } from 'url';
import { db } from '../db/connection.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

router.get('/login.html', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/login.html'));
});

router.post('/login', async (req, res) => {
  const { user_name, password } = req.body;

  try {
    const [rows] = await db.query(
      'SELECT * FROM users WHERE user_name=?',
      [user_name]
    );

    if (!rows.length)
      return res.json({ error: 'ユーザーが存在しません' });

    const user = rows[0];
    const match = await bcrypt.compare(password, user.password);

    if (!match)
      return res.json({ error: 'ユーザー名またはパスワードが違います' });

    // セッションセット
    req.session.userId = user.user_id;
    req.session.userName = user.user_name;
    req.session.role = user.role;

    // ▼▼▼ ロール別の遷移 ▼▼▼

    //管理者 → 管理画面
    if (user.role === 'admin') {
      return res.json({ redirect: '/regist.html' });
    }

    //先生 → 授業作成ページ
    if (user.role === 'teacher') {
      return res.json({ redirect: '/teacher' });
    }

    //学生 → WebAuthn 必須
    if (user.role === 'student') {

      // 生体認証 未登録 → 登録ページへ
      if (user.bio_enabled === 0) {
        return res.json({ redirect: '/webauthn_regist.html', role: user.role });
      }

      // 生体認証 済み → 生体認証ページへ
      // 認証成功 → index.html に移動させる
      return res.json({ redirect: '/webauthn_auth.html', role: user.role });
    }

  } catch (err) {
    console.error('❌ /login エラー:', err);
    res.json({ error: 'サーバーエラーが発生しました' });
  }
});

router.post('/api/change_password', async (req, res) => {
  const { user_name, new_password } = req.body;

  if (!user_name || !new_password)
    return res.status(400).json({ error: 'パスワードを入力してください' });

  try {
    const hashed = await bcrypt.hash(new_password, 10);
    await db.execute(
      'UPDATE users SET password=? WHERE user_name=?',
      [hashed, user_name]
    );
    return res.json({ success: true });
  } catch (err) {
    console.error('❌ /api/change_password エラー:', err);
    res.status(500).json({ error: 'サーバーエラー' });
  }
});

router.get('/api/session', (req, res) => {
  if (req.session.userId)
    return res.json({
      user_name: req.session.userName,
      role: req.session.role
    });

  return res.json({});
});

router.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login.html'));
});

export default router;