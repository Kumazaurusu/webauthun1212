// routes/attendance.js
import express from 'express';
import { db } from '../db/connection.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

router.post('/', authMiddleware, async (req, res) => {
  const { user_id, group_id, method, status } = req.body;
  if (!user_id || !group_id || !method || !status)
    return res.status(400).json({ error: '必須パラメータが足りません' });

  try {
    const [result] = await db.execute(
      'INSERT INTO attendance (user_id, group_id, date, timestamp, method, status) VALUES (?, ?, CURDATE(), NOW(), ?, ?)',
      [user_id, group_id, method, status]
    );
    res.json({ message: '出席を記録しました', attendance_id: result.insertId });
  } catch (err) {
    res.status(500).json({ error: 'DBエラー' });
  }
});

export default router;