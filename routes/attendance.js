// routes/attendance.js
import express from 'express';
import { db } from '../db/connection.js';
import { authOnly, teacherOnly } from '../middleware/auth.js';

const router = express.Router();

/* ----------------------------------
   📌 学生：QRスキャン → 出席判定＆登録
---------------------------------- */
router.get("/redirect", authOnly, async (req, res) => {
  const room = req.query.room;
  const userId = req.session.userId;

  console.log("★ QR /redirect", { room, userId });

  if (!room) return res.status(400).send("room が必要です");

  try {
    const weekdayNum = new Date().getDay(); // 0..6

    const [rows] = await db.query(
      `SELECT cg.group_id, cg.class_id, cg.start_time, cg.end_time,
              c.class_name, c.subject_code
       FROM class_groups AS cg
       JOIN classes AS c ON cg.class_id = c.class_id
       WHERE cg.room = ?
         AND cg.day_of_week = ?
         AND TIME(NOW()) BETWEEN cg.start_time AND cg.end_time
       LIMIT 1`,
      [room, weekdayNum]
    );

    if (rows.length === 0) {
      return res.send(`
        <h2>現在この教室では授業がありません</h2>
        <p>教室: ${room}</p>
      `);
    }

    const cls = rows[0];

    // ---- 遅刻・欠席判定 ----
    const now = new Date();
    const [h, m, s = 0] =
      cls.start_time.split(':').map(p => parseInt(p, 10) || 0);
    const start = new Date();
    start.setHours(h, m, s, 0);

    const diffMin = Math.floor((now - start) / 60000);

    let status = "無効"; // 🔹デフォルト（教室に早すぎ or 終了後も無効）

    // 出席判定
    if (diffMin <= 0 && diffMin >= -15) {
      status = "出席";
    } else if (diffMin <= 30 && diffMin > 0) {
      status = "遅刻";
    } else if (diffMin > 30 && diffMin <= (60 * 3)) {
      status = "欠席"; // 授業終了までは欠席扱い（例：3時間以内）
    }

    console.log("diffMin:", diffMin, "→ status:", status);

    // -------- 重複チェック --------
    const [exists] = await db.query(
      `SELECT * FROM attendance
       WHERE user_id = ? AND group_id = ? AND date = CURDATE()`,
      [userId, cls.group_id]
    );

    if (exists.length > 0) {
      return res.send(`
        <h2>⚠️ すでに出席済みです</h2>
        <p>${cls.class_name} (${cls.subject_code})</p>
        <p>今日の登録は1回だけです</p>
      `);
    }

    // -------- DB登録 --------
    await db.query(
      `INSERT INTO attendance 
       (user_id, group_id, date, timestamp, method, status)
       VALUES (?, ?, CURDATE(), NOW(), 'QR', ?)`,
      [userId, cls.group_id, status]
    );

    return res.send(`
      <div style="text-align:center; padding:40px;">
        <h1>✅ 出席完了！</h1>
        <p>科目：${cls.class_name} (${cls.subject_code})</p>
        <p>教室：${room}</p>
        <p>判定：<b>${status}</b></p>
        <p>登録時刻：${new Date().toLocaleTimeString()}</p>
      </div>
    `);

  } catch (err) {
    console.error("❌ /redirect エラー:", err);
    return res.status(500).send("サーバーエラーが発生しました");
  }
});


/* ----------------------------------
   ✨ 先生：現在の授業確認（任意）
---------------------------------- */
router.get("/api/active/list", authOnly, teacherOnly, async (req, res) => {
  const [rows] = await db.execute(`
    SELECT a.room_id, a.group_id, c.class_name
    FROM active_sessions a
    JOIN class_groups g ON a.group_id = g.group_id
    JOIN classes c ON g.class_id = c.class_id
  `);
  res.json(rows);
});


export default router;