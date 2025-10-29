// db.js
// db.js
import mysql from 'mysql2/promise';

export const db = await mysql.createConnection({
  host: 'localhost',
  user: 'root',          // DBユーザー名
  password: '', // DBパスワード
  database: 'attendance_db'
});

console.log('✅ DB接続完了');

// db.connect(err => {
//   if (err) {
//     console.error('❌ MySQL接続エラー:', err);
//   } else {
    
//   }
// });
