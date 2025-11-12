// server.js
import express from 'express';
import session from 'express-session';
import path from 'path';
import { fileURLToPath } from 'url';

// 各モジュール読み込み
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import webauthnRoutes from './routes/webauthn.js';
import attendanceRoutes from './routes/attendance.js';
import userRoutes from './routes/user.js';

const app = express();
const port = 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(session({
  secret: 'your-secret-key',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: 60 * 60 * 24 * 1000 // 1日
  }
}));

// 静的ファイル
app.use(express.static(path.join(__dirname, 'public')));

// ルート登録
app.use('/', authRoutes);
app.use('/admin', adminRoutes);
app.use('/api/webauthn', webauthnRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/user', userRoutes);

// サーバ起動
app.listen(port, () => console.log(`🚀 サーバ起動: http://localhost:${port}`));