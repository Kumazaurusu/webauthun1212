// routes/teacher.js
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { db } from "../db/connection.js";
import { authOnly, teacherOnly } from "../middleware/auth.js";

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ==========================
// 📌 教師用 HTML 配信
// ==========================

// 教師メニュー
router.get("/", authOnly, teacherOnly, (req, res) => {
  res.sendFile(path.join(__dirname, "../public/teacher/teacher.html"));
});

// 授業（classes）
router.get("/classes", authOnly, teacherOnly, (req, res) => {
  res.sendFile(path.join(__dirname, "../public/teacher/teacher_classes.html"));
});

// グループ（class_groups）
router.get("/groups", authOnly, teacherOnly, (req, res) => {
  res.sendFile(path.join(__dirname, "../public/teacher/teacher_groups.html"));
});

// QR発行
router.get("/qr", authOnly, teacherOnly, (req, res) => {
  res.sendFile(path.join(__dirname, "../public/teacher/teacher_qr.html"));
});

// 出席管理
router.get("/attendance", authOnly, teacherOnly, (req, res) => {
  res.sendFile(path.join(__dirname, "../public/teacher/teacher_attendance.html"));
});

// ==========================
// Classes CRUD
// ==========================
//一覧取得
router.get("/api/classes", authOnly, teacherOnly, async (req, res) => {
  const [rows] = await db.query("SELECT * FROM classes ORDER BY class_id ASC");
  res.json(rows);
});

//追加
router.post("/api/classes", authOnly, teacherOnly, async (req, res) => {
  const { class_name, subject_code } = req.body;
  await db.execute(
    "INSERT INTO classes (class_name, subject_code) VALUES (?, ?)",
    [class_name, subject_code || null]
  );
  res.json({ success: true });
});

//更新
router.put("/api/classes/:id", authOnly, teacherOnly, async (req, res) => {
  const { class_name, subject_code } = req.body;
  await db.execute(
    "UPDATE classes SET class_name=?, subject_code=? WHERE class_id=?",
    [class_name, subject_code || null, req.params.id]
  );
  res.json({ success: true });
});

//削除
router.delete("/api/classes/:id", authOnly, teacherOnly, async (req, res) => {
  await db.execute("DELETE FROM classes WHERE class_id=?", [req.params.id]);
  res.json({ success: true });
});

// ==========================
// 📌 Class Groups CRUD
// ==========================
router.get("/api/groups", authOnly, teacherOnly, async (req, res) => {
  const [rows] = await db.query(`
    SELECT g.*, c.class_name
    FROM class_groups g
    JOIN classes c ON g.class_id = c.class_id
    ORDER BY g.group_id ASC
  `);
  res.json(rows);
});

router.post("/api/groups", authOnly, teacherOnly, async (req, res) => {
  const {
    class_id, day_of_week, period, group_name,
    room, start_time, end_time, teacher_id
  } = req.body;

  await db.execute(
    `INSERT INTO class_groups
     (class_id, day_of_week, period, group_name, room, start_time, end_time, teacher_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      class_id, day_of_week, period, group_name,
      room, start_time, end_time, teacher_id
    ]
  );

  res.json({ success: true });
});

router.put("/api/groups/:id", authOnly, teacherOnly, async (req, res) => {
  const {
    class_id, day_of_week, period, group_name,
    room, start_time, end_time, teacher_id
  } = req.body;

  await db.execute(
    `UPDATE class_groups SET
      class_id=?, day_of_week=?, period=?,
      group_name=?, room=?, start_time=?, end_time=?, teacher_id=?
    WHERE group_id=?`,
    [
      class_id, day_of_week, period, group_name,
      room, start_time, end_time, teacher_id, req.params.id
    ]
  );

  res.json({ success: true });
});

router.delete("/api/groups/:id", authOnly, teacherOnly, async (req, res) => {
  await db.execute("DELETE FROM class_groups WHERE group_id=?", [req.params.id]);
  res.json({ success: true });
});

// ==========================
// 📌 Teacher 一覧取得 API（class_groups用）
// ==========================
router.get("/api/teachers", authOnly, teacherOnly, async (req, res) => {
  const [rows] = await db.query(`
    SELECT user_id AS teacher_id, user_name 
    FROM users 
    WHERE role='teacher'
    ORDER BY user_id ASC
  `);
  res.json(rows);
});

// ================================
// 出席一覧取得 API
// ================================
router.get('/api/attendance/list', authOnly, teacherOnly, async (req, res) => {
  const { class_id, date, keyword } = req.query;

  let sql = `
    SELECT
      a.attendance_id,
      u.user_name,
      c.class_name,
      a.date,
      a.timestamp,
      a.method,
      a.status
    FROM attendance a
    JOIN users u ON a.user_id = u.user_id
    JOIN class_groups g ON a.group_id = g.group_id
    JOIN classes c ON g.class_id = c.class_id
    WHERE 1=1
  `;

  const params = [];

  if (class_id) {
    sql += " AND c.class_id = ?";
    params.push(class_id);
  }

  if (date) {
    sql += " AND a.date = ?";
    params.push(date);
  }

  if (keyword) {
    sql += " AND u.user_name LIKE ?";
    params.push(`%${keyword}%`);
  }

  sql += " ORDER BY a.timestamp DESC";

  try {
    const [rows] = await db.query(sql, params);
    res.json(rows);
  } catch (err) {
    console.error("attendance list error:", err);
    res.status(500).json({ error: "DBエラー" });
  }
});

export default router;