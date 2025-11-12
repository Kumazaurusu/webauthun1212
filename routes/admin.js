// routes/admin.js
import express from 'express';
import bcrypt from 'bcrypt';
import path from 'path';
import { fileURLToPath } from 'url';
import { db } from '../db/connection.js';
import { adminOnly } from '../middleware/auth.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 管理者専用ページ
router.get('/regist.html', adminOnly, (req, res) => {
  res.sendFile(path.join(__dirname, '../public/regist.html'));
});

// 新規ユーザー登録
router.post('/regist', adminOnly, async (req, res) => {
  const { user_name, password, role } = req.body;
  if (!user_name || !password || !role)
    return res.status(400).json({ error: '全ての項目を入力してください' });

  try {
    const hashed = await bcrypt.hash(password, 10);
    await db.execute(
      'INSERT INTO users (user_name, password, role, bio_enabled) VALUES (?, ?, ?, ?)',
      [user_name, hashed, role, 0]
    );
    res.json({ success: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'このユーザー名は既に存在します' });
    res.status(500).json({ error: '登録中にサーバーエラーが発生しました' });
  }
});

export default router;