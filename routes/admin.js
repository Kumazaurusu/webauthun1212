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

// admin 専用画面
router.get('/regist.html', adminOnly, (req, res) => {
  res.sendFile(path.join(__dirname, '../public/regist.html'));
});

//ユーザー削除（複数対応）
router.post("/delete", adminOnly, async (req, res) => {
  const { ids } = req.body;

  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "削除対象が指定されていません" });
  }

  try {
    // IN (?) を動的に作るためプレースホルダー生成
    const placeholders = ids.map(() => "?").join(",");
    const sql = `DELETE FROM users WHERE user_id IN (${placeholders})`;

    await db.execute(sql, ids);

    res.json({ success: true });

  } catch (err) {
    console.error("❌ 削除エラー:", err);
    res.status(500).json({ error: "削除中にエラーが発生しました" });
  }
});


// ユーザー情報更新
router.post('/update', adminOnly, async (req, res) => {
  const { user_id, user_name, role, bio_enabled } = req.body;

  if (!user_id) {
    return res.status(400).json({ error: 'user_id が必要です' });
  }

  try {
    await db.execute(
      "UPDATE users SET user_name = ?, role = ?, bio_enabled = ? WHERE user_id = ?",
      [user_name, role, bio_enabled, user_id]
    );

    res.json({ success: true });
  } catch (err) {
    console.error("❌ 更新エラー:", err);
    res.status(500).json({ error: "更新時にエラーが発生しました" });
  }
});

// admin 新規登録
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

    res.status(500).json({ error: 'サーバーエラー' });
  }
});

// 一括更新
router.post("/bulk-update", adminOnly, async (req, res) => {
  const { user_ids, role, bio_enabled } = req.body;

  if (!user_ids || user_ids.length === 0) {
    return res.json({ success: false, error: "ユーザーが選択されていません" });
  }

  try {
    // --- ロール更新 ---
    if (role !== "") {
      const placeholders = user_ids.map(() => '?').join(',');
      const sql = `UPDATE users SET role = ? WHERE user_id IN (${placeholders})`;
      await db.execute(sql, [role, ...user_ids]);
    }

    // --- Bio 更新 ---
    if (bio_enabled !== "") {
      const placeholders = user_ids.map(() => '?').join(',');
      const sql = `UPDATE users SET bio_enabled = ? WHERE user_id IN (${placeholders})`;
      await db.execute(sql, [bio_enabled, ...user_ids]);
    }

    return res.json({ success: true });

  } catch (err) {
    console.error("❌ 一括更新エラー:", err);
    return res.json({ success: false, error: "DB更新エラー" });
  }
});

// ★ ユーザー一覧 API （ここを正しくする）
router.get('/users', adminOnly, async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT user_id,user_name,role,bio_enabled,webauthn_credential_id
      FROM users
      ORDER BY user_id ASC
    `);

    res.json({ users: rows });

  } catch (err) {
    console.error('❌ ユーザ一覧取得エラー:', err);
    return res.status(500).json({ error: 'ユーザ一覧取得に失敗しました' });
  }
});

export default router;