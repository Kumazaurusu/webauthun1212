// db.js
import mysql from 'mysql2';

export const db = mysql.createConnection({
  host: 'localhost',
  user: 'root',
  password: '', // XAMPPは通常空
  database: 'attendance_db' // あなたが作ったDB名
});

db.connect(err => {
  if (err) {
    console.error('❌ MySQL接続エラー:', err);
  } else {
    console.log('✅ MySQL接続成功');
  }
});
