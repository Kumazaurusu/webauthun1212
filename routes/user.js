// routes/user.js
import express from 'express';
import bcrypt from 'bcrypt';
import { db } from '../db/connection.js';

const router = express.Router();

router.post('/change_password', async (req, res) => {
  const { user_name, new_password } = req.body;
  if (!user_name || !new_password)
    return res.status(400).json({ error: 'パスワードを入力してください' });

  try {
    const hashed = await bcrypt.hash(new_password, 10);
    await db.execute('UPDATE users SET password=? WHERE user_name=?', [hashed, user_name]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'サーバーエラー' });
  }
});

export default router;