// server.js
import express from 'express';
import session from 'express-session';
import path from 'path';
import { fileURLToPath } from 'url';

import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import webauthnRoutes from './routes/webauthn.js';
import teacherRoutes from './routes/teacher.js';
import { authOnly, adminOnly } from './middleware/auth.js';
import attendanceRoutes from "./routes/attendance.js";
import { db } from './db/connection.js';

import { performance } from 'perf_hooks';

import http from 'http';
import { Server as SocketServer } from 'socket.io';
import { NFC } from 'nfc-pcsc';

const app = express();
const port = 3000;

app.set('trust proxy', 1);

// paths
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// middleware
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(session({
  secret: "your-secret-key",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: 24 * 60 * 60 * 1000
  }
}));

// ルート登録（静的ファイルより前に！！！）
app.use('/', authRoutes);
app.use('/webauthn', webauthnRoutes);
app.use('/admin', adminRoutes);
app.use('/teacher', teacherRoutes);
app.use('/', attendanceRoutes);

// 🔒 admin専用 — 直打ち対策
app.get('/regist.html', adminOnly, (req, res) => {
  res.sendFile(path.join(__dirname, 'public/regist.html'));
});

// 静的ファイル（最後！）
app.use(express.static(path.join(__dirname, 'public')));
app.use('/js', express.static(path.join(__dirname, 'public/js')));

// ログアウト
app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login.html'));
});




// --------------------
// --------------------
// NFC + Socket.io 追加部分
// --------------------
// --------------------
// 新しいExpress APIエンドポイント: 認証済みユーザー情報を取得 postではなくget
// --------------------
// server.js (修正後の抜粋)
app.get('/api/user/info', authOnly, async (req, res) => {
  const userId = req.session.userId;
  try {
    // 💡 nfc_card と nfc_phone の両方を取得
    const [rows] = await db.execute('SELECT user_name, nfc_ic, nfc_hce FROM users WHERE user_id = ?', [userId]);
    if (rows.length > 0) {
      res.json({
        success: true,
        userId: userId,
        username: rows[0].user_name,
        // 💡 ICカードとスマホの紐付け状態を個別にチェック
        isCardAssociated: !!rows[0].nfc_ic, // nfc_cardがあればtrue
        isPhoneAssociated: !!rows[0].nfc_hce // nfc_phoneがあればtrue
      });
    } else {
      res.status(404).json({ success: false, message: '認証済みユーザーがデータベースに見つかりません。' });
    }// if-else
  } catch (err) {
    console.error('ユーザー情報取得エラー:', err);
    res.status(500).json({ success: false, message: 'DBエラー' });
  }// try-catch
});

// ------------------------------------
// HCE（Python）からの結果を受け取るAPIエンドポイント
// ------------------------------------
// Pythonスクリプトに設定した NODE_API_URL と一致させる: /api/nfc/hce-result
app.post('/api/nfc/hce-result', async (req, res) => {
  const { idm } = req.body;
    
    try {
        if (!idm) {
            // 💡 修正: 400エラーの場合も return で処理を終了させる
            return res.status(400).json({ success: false, message: 'IDm is required' });
        }// if
        
        // record_attendance を実行
        await record_attendance(idm, 'HCE'); 
        
        // 💡 【重要】成功レスポンスを返した後、return で処理を確実に終了させる
        //    (この行がエラーログで示された「:342:21」付近である可能性が高いです)
        return res.json({ success: true, message: 'HCE ID processed via Socket.IO' });
    } catch (error) {
        console.error("HCE API処理エラー:", error);
        // エラー発生時も、ヘッダーが未送信の場合のみレスポンスを返す
        if (!res.headersSent) {
            return res.status(500).json({ success: false, message: 'Internal server error during attendance processing.' });
        }
        // ヘッダー送信済みなら何もせず、二重レスポンスを防ぐ
    }// try-catch
});

// 💡 ngrokなどのプロキシからの転送ヘッダーを信頼する設定を追加
// (HTTPS接続を正しく認識するために重要)
app.set('trust proxy', 1); // 1番目のプロキシ（ngrok）を信頼

// 💡 ダミー変数削除。代わりにSocket IDと認証済みユーザーIDを紐づけるマップを使用
const socketIdToAuthUserId = {}; // { socket.id: user_id }
const last_read_timestamp = {}; // クールダウン用

let clientSocket = null;

const httpServer = http.createServer(app);

// Socket.IOにCORS設定を追加 (client.jsが別オリジンからアクセスする可能性があるため)
const io = new SocketServer(httpServer, {
  cors: {
    // 💡 ngrokのホスト名をCORSのoriginに明示的に追加（念のため）
    origin: [
    "*", // 開発用にすべてのオリジンを許可 (既存)
    "https://loganiaceous-presufficient-aron.ngrok-free.dev" // ngrokホスト名を追加
    ],
    methods: ["GET", "POST"]
  }// cors
});// io

const nfc = new NFC();
// --- HCE (Host Card Emulation / スマホ) 用 APDU コマンド ---
// 1. HCE アプリケーションを選択する APDU (Pythonの SELECT_CMD に対応)
const HCE_SELECT_AID = Buffer.from([0x00, 0xA4, 0x04, 0x00, 0x07, 0xF0, 0x12, 0x34, 0x56, 0x78, 0x90, 0xFF]);
// 2. 選択したアプリケーションからユーザーIDを取得する APDU (Pythonの AUTH_CMD に対応)
const HCE_GET_USER_ID = Buffer.from([0x00, 0x01, 0x00, 0x00, 0x10]); // INS=0x01 (ユーザーID取得用)
const GET_UID_APDU = Buffer.from([0xFF, 0xCA, 0x00, 0x00, 0x00]); // ICカード UID取得用

// ICカードの自動処理を待つためのフラグ
let isProcessingCard = false;
let isProcessingICCard = false;

/**
 * ユーザーIDからユーザー名を取得する
 * @param {number} userId - ユーザーID
 * @returns {Promise<string|null>} ユーザー名、または見つからなかった場合はnull
 */
async function getUserNameById(userId) {
  try {
    const [rows] = await db.execute('SELECT user_name FROM users WHERE user_id = ?', [userId]);
    return rows.length > 0 ? rows[0].user_name : null;
  } catch (err) {
    console.error('ユーザー名取得エラー:', err);
    return null;
  }// try-catch
}// getUserNameById

// ------------------------------------
// 💡 VARBINARY対応のため、IDm文字列をBufferに変換する共通ヘルパー
// ------------------------------------
function idmToBuffer(idm) {
  if (typeof idm === 'string') {
    // IDm文字列はASCII/HEX文字のみで構成されていると仮定
    return Buffer.from(idm, 'ascii');
  }// if
  return idm; // 既にBufferの場合、またはnull/undefinedの場合はそのまま返す
}// idmToBuffer

// ------------------------------------
// DB操作関数: カード紐付け (単一カード制約付き)
// ------------------------------------
async function register_card(userId, idm, socket, type = 'IC') {
  const nfc_column = type === 'HCE' ? 'nfc_hce' : 'nfc_ic'; // 登録対象カラム
  const columnNameForDisplay = type === 'HCE' ? 'スマホ (HCE)' : 'ICカード'; // 表示用名称

  // IDm文字列をBufferに変換
  const idmBuffer = idmToBuffer(idm);

  try {
    // 1. ユーザーが既にそのタイプ (ICカード/スマホ) の情報を持っているか確認 (多重紐付け防止)
    const [existing] = await db.execute(`SELECT ${nfc_column} FROM users WHERE user_id = ? AND ${nfc_column} IS NOT NULL`, [userId]);
    if (existing.length > 0 && existing[0][nfc_column]) {
      // Bufferを16進数文字列に変換して表示 (MySQLの仕様により、Bufferとして返される)
      const existingIdmHex = existing[0][nfc_column].toString('hex').toUpperCase(); 
      const message = `❌ ユーザー ${userId} には既に ${columnNameForDisplay} (${existingIdmHex}) が紐付けられています。`;
      console.log(message);
      socket.emit('association_failure', { message: message });
      return false;
    }// if

    // 2. 他のユーザーが既にこのIDmを使用していないか確認 (カード/スマホの重複使用防止)
    //const [otherUser] = await db.execute(`SELECT user_name FROM users WHERE ${column} = ?`, [idm]);
    const [otherUser] = await db.execute(
      `SELECT user_name FROM users 
      WHERE user_id != ? AND (nfc_ic = ? OR nfc_hce = ?)`, 
      [userId, idmBuffer, idmBuffer] // ログイン中のユーザーIDと、登録しようとしているIDmを渡す
    );
    if (otherUser.length > 0) {
      const message = `❌ このIDm (${idm}) は、既に他のユーザー (${otherUser[0].user_name}) のICカードまたはスマホに紐付けられています。`;
      console.log(message);
      socket.emit('association_failure', { message: message });
      return false;
    }// if

    // 3. 紐付けを実行
    await db.execute(`UPDATE users SET ${nfc_column} = ? WHERE user_id = ?`, [idmBuffer, userId]);

    const message = `✨ ${columnNameForDisplay}をユーザー ${userId} に紐付けました!`;
    console.log(`\n${message}`);

    // 紐付けが完了したら、そのユーザーの待機状態を解除
    delete socketIdToAuthUserId[socket.id];

    socket.emit('association_success', {
      userId: userId,
      idm: idm,
      message: message,
      type: type // 💡 紐付けたタイプをクライアントに通知
    });

    return true;
  } catch (err) {
    console.error('カード紐付けエラー:', err);
    socket.emit('association_failure', { message: 'サーバー側のDBエラーにより紐付けに失敗しました。' });
    return false;
  }// try-catch
}// register_card

// ------------------------------------
// DB操作関数: 出席確認と記録 (メインロジック)
// ------------------------------------
async function record_attendance(idm, method = 'IC') {
  console.log(`\n[${method}] IDm/UserID: ${idm} で出席処理を開始します...`);
  const now = performance.now();
  const lastTime = last_read_timestamp[idm] || 0;
  // IDm文字列をBufferに変換
  const idmBuffer = idmToBuffer(idm);

  if (now - lastTime < 2000) {
    return; // クールダウン中
  }// if
  last_read_timestamp[idm] = now;

  try {
    // 1. IDmからユーザーを検索し、カードが紐付いているか確認
    // 1. IDmが nfc_card と nfc_phone のどちらに紐付いているかを検索
    const [rows] = await db.execute(
      `SELECT user_id, user_name, 
      CASE
        WHEN nfc_ic = ? THEN 'IC'
        WHEN nfc_hce = ? THEN 'HCE'
        ELSE NULL
      END AS actual_method
      FROM users 
      WHERE nfc_ic = ? OR nfc_hce = ?`, 
      [idmBuffer, idmBuffer, idmBuffer, idmBuffer]
    );
    //const [rows] = await db.execute('SELECT user_id, user_name FROM users WHERE nfc_card = ?', [idm]);
    const user = rows.length > 0 ? rows[0] : null;

    if (user) {
      // 2. ユーザーが見つかった場合 (出席確認)
      // attendanceテーブルへの記録とクライアントへの通知に使用する
      const actualMethod = user.actual_method || method;

      const currentTime = new Date().toLocaleString('ja-JP', {
        hour12: false, 
        year: 'numeric', 
        month: '2-digit', 
        day: '2-digit', 
        hour: '2-digit', 
        minute: '2-digit', 
        second: '2-digit'
      });


      const weekdayNum = new Date().getDay();
      
      // ここでattendanceテーブルに出席を記録する（省略。通知のみ）
      // 出席情報をDBに追記 (INSERT) する
      // 暫定的なグループIDを設定（システムがどの授業/グループの出席と見なすかによる）
      // 現状、NFCタッチ時にグループIDを特定する情報がないため、ここでは仮のグループID '1' を使用します。
      const [classes] = await db.execute(`
        SELECT cg.group_id, cg.start_time, cg.end_time,
               c.class_name, c.subject_code
        FROM enrollments e
        JOIN class_groups cg ON e.group_id = cg.group_id
        JOIN classes c ON cg.class_id = c.class_id
        WHERE e.user_id = ?
          AND cg.day_of_week = ?
          AND TIME(NOW()) BETWEEN cg.start_time AND cg.end_time
        LIMIT 1
      `, [user.user_id, weekdayNum]);
      
      if (classes.length === 0) {
        console.log("⏱ 授業時間外 / 履修していません");
        io.emit('server_error', {
          message: `授業時間外または履修していません`
        });
        return;
      }
      
      const cls = classes[0];
      const groupId = cls.group_id;
      
      // ---- 遅刻・欠席判定 ----
      const now = new Date();
      const [h, m, s = 0] =
        cls.start_time.split(':').map(p => parseInt(p, 10) || 0);
      const start = new Date();
      start.setHours(h, m, s, 0);
      
      const diffMin = Math.floor((now - start) / 60000);
      
      let status = "無効";
      if (diffMin <= 0 && diffMin >= -15) {
        status = "出席";
      } else if (diffMin <= 30 && diffMin > 0) {
        status = "遅刻";
      } else if (diffMin > 30 && diffMin <= (60 * 3)) {
        status = "欠席";
      }
      
      console.log("diffMin:", diffMin, "→ status:", status);
      
      // 🔁 重複防止（1日1回）
      const [exists] = await db.execute(
        `SELECT * FROM attendance
         WHERE user_id = ? AND group_id = ? AND date = CURDATE()`,
        [user.user_id, groupId]
      );
      
      if (exists.length > 0) {
        console.log("⚠️ NFC 重複登録 → 出席済み");
        return;
      }
      
      // ✔️ 出席登録
      const [insertResult] = await db.execute(
        `INSERT INTO attendance
         (user_id, group_id, date, timestamp, method, status)
         VALUES (?, ?, CURDATE(), NOW(), ?, ?)`,
        [user.user_id, groupId, actualMethod, status]
      );
      
      console.log(`🎉 NFC出席：${user.user_name} / ${cls.class_name} / ${status}`);

      // 🎉 NFC 出席通知メッセージ
      const message = `NFC出席登録: ${user.user_name} / ${cls.class_name} / ${status}`;

      // クライアントへ通知
      io.emit('attendance_success', {
        userId: user.user_id,
        userName: user.user_name,
        time: currentTime,
        status: status,
        method: actualMethod,
        message: message
      });

      const updatedLog = await getAttendanceLog();
      io.emit('updated_attendance_log', { log: updatedLog });
      // 全クライアントに最新のログを送信し、履歴を更新させる
      if (clientSocket) {
        // clientSocket.emit('attendance_success', {
        //     // ... データ ...
        //     userId: user.user_id,
        //     userName: user.user_name, // 💡 追加
        //     time: currentTime,
        //     status: status, // 💡 追加 (DBに挿入した値)
        //     method: actualMethod, // 💡 actualMethod を使用
        //     message: message // 💡 メッセージにも actualMethod を含める
        // });
        //clientSocket.emit('updated_attendance_log', { log: updatedLog });
      }
    }else {
      // 3. IDmが見つからなかった場合 (未登録カード)
      const message = `⚠️ 未登録のカードIDm (${idm}) が読み取られました。`;
      console.log(`${message}`);

      // 接続中のクライアントの中から、紐付け待機中のクライアント (socketIdToAuthUserIdに存在する) にのみ紐付けプロンプトを通知
      let isAnyClientReadyToAssociate = false;
      for (const socketId in socketIdToAuthUserId) {
        const readySocket = io.sockets.sockets.get(socketId);

        // 💡 修正 1: 待機オブジェクトから userId を取得
        const authData = socketIdToAuthUserId[socketId];
        const userId = authData.userId;
        // IC or HCE
        const type = authData.type;

        if (readySocket && userId) {
          isAnyClientReadyToAssociate = true;
          
          // ユーザー名を取得
          const userName = await getUserNameById(userId);
          const deviceType = type === 'HCE' ? 'スマホ (HCE)' : 'ICカード';
          
          // 💡 修正 3: メッセージにユーザー名を含める
          const promptMessage = message + 
            ` ログイン中のユーザー (**${userName || '不明なユーザー'}**) の ${deviceType} として紐付けますか？`;

          readySocket.emit('unregistered_card_prompt', {
            idm: idm,
            message: promptMessage,
            type: type // IC or HCE
          });
        }// if
      }// for

      // 待機中のクライアントがいない場合は、汎用的な未登録通知を送る
      if (!isAnyClientReadyToAssociate) {
        io.emit('unregistered_card', {
          idm: idm,
          message: message + ' 紐付けを行うには、ログインした状態でページを開き、カードをかざしてください。'
        });
      }// if
    }// if-else
  } catch (err) {
    console.error('DB/出席処理エラー:', err);
    io.emit('server_error', { message: 'NFC処理中にサーバー側のDBエラーが発生しました。' });
  }// try-catch
}// record_attendance

/**
 * DBから直近の出席記録を取得し、クライアントへ送信可能な形式に整形する
 * @returns {Array} 整形された出席ログの配列
 */
async function getAttendanceLog() {
  try {
    const [rows] = await db.execute(
      `SELECT a.timestamp, a.status, a.method, u.user_name
      FROM attendance a
      JOIN users u ON a.user_id = u.user_id
      ORDER BY a.timestamp DESC
      LIMIT 50`
    );

    const log = rows.map(row => ({
      userName: row.user_name,
      // DateオブジェクトのtoLocaleStringで整形
      time: row.timestamp.toLocaleString('ja-JP', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      status: row.status,
      method: row.method
    }));
    return log;
  } catch (err) {
    console.error('履歴取得エラー:', err);
    return [];
  }// try-catch
}

// ------------------------------------
// Socket.IO接続イベント (修正)
// ------------------------------------
io.on('connection', async (socket) => { // 💡 async を追加
  clientSocket = socket;
  console.log('ブラウザ接続:', socket.id);
  socket.emit('status', { message: 'NFCサーバー接続成功' });

  // 接続時に過去の出席履歴をクライアントに送信
  const initialLog = await getAttendanceLog();
  socket.emit('initial_attendance_log', { log: initialLog });

  socket.on('authenticate', async (data) => {
    const { userId, type } = data; // 💡 type: 'card' or 'phone'
    const column = type === 'HCE' ? 'nfc_hce' : 'nfc_ic';
    const columnNameForDisplay = type === 'HCE' ? 'スマホ (HCE)' : 'ICカード';

    if (userId) {
      // DBを叩いて、ユーザーが既にそのタイプ(card/phone)の情報を保有しているかチェック
      const [rows] = await db.execute(`SELECT user_name, ${column} FROM users WHERE user_id = ?`, [userId]);
      if (rows.length === 0) {
        // ユーザーが見つからない場合の処理
        socket.emit('error', { message: 'ユーザーが見つかりません。' });
        return;
      }// if
      // ユーザー名を取得
      const userName = rows[0].user_name;
      if (rows.length > 0 && rows[0][column]) {
        // 既に紐付いている場合
        socket.emit('already_associated', { message: `ユーザー ${userId} は既に${columnNameForDisplay}紐付け済みです。` });
      } else {
        // 未紐付けの場合のみ、紐付け待機状態にする
        // 💡 待機状態に type を追加
        socketIdToAuthUserId[socket.id] = { userId: userId, type: type, userName: userName }; 
        socket.emit('ready_for_association', { userId: userId, message: `NFCリーダーに${columnNameForDisplay}をかざして紐付けを完了してください。` });
      }// if-else
    }// if
  });
  // 💡 修正 1: クライアントが未登録カードの紐付けを許可した場合
  socket.on('confirm_association', (data) => {
    const authData = socketIdToAuthUserId[socket.id];

    // 💡 修正: data.idm と data.type を使用するようにロジックを修正
    if (authData && authData.userId && data.idm && data.type) {
      // 紐付け処理を実行。data.type (IC or HCE) を register_card に渡す
      register_card(authData.userId, data.idm, socket, data.type); 
      // 💡 紐付けが成功・失敗に関わらず、この待機状態は解除されます (register_card内で処理されることを想定)。
      //    ここでは、確実を期すために明示的に削除します。
      delete socketIdToAuthUserId[socket.id]; 
    } else {
      console.error('❌ confirm_associationエラー: 必要なデータが不足しています。', data, authData);
      socket.emit('association_failure', { message: '紐付けデータが不完全です。操作をやり直してください。' });
    }// if-else
  });
  // 💡 修正 2: 紐付けキャンセル処理を追加
  socket.on('cancel_association', (data) => {
    const userIdToCancel = data.userId;
    const currentAuthData = socketIdToAuthUserId[socket.id];

    if (currentAuthData && currentAuthData.userId === userIdToCancel) {
      delete socketIdToAuthUserId[socket.id]; // 待機状態を解除
      console.log(`✅ ユーザーID ${userIdToCancel} の紐付け待機状態をキャンセルしました。`);
      // クライアントには特に何も返さなくても、client.js側で表示はリセットされます
    }// if
  });

  socket.on('disconnect', () => {
    // 切断時に紐付け待機状態を解除
    delete socketIdToAuthUserId[socket.id];
    console.log(`クライアントが切断されました。Socket ID: ${socket.id}`);
  });
});

// ------------------------------------
// NFCリーダーイベント (修正なし、record_attendanceを呼ぶ)
// ------------------------------------
nfc.on('reader', reader => {
  console.log(`${reader.reader.name} が接続されました`);

  reader.on('card', card => {
    // 💡 ICカードは引き続きnfc-pcscで処理
    //console.log(`\nICカード検出: ${card.uid}`);
    let idm = card.uid ? card.uid.toUpperCase() : null;
    if (idm) {
      record_attendance(idm, 'IC'); 
    } else {
      console.log(`⚠️ ICカードのUID/IDmを取得できませんでした。`);
    }// if-else
  });

  // 3. カード離脱イベント
  reader.on('card.deactivated', card => {
    console.log(`カードが離れました。`);
    // 完全にカードが離れたらフラグをリセット
    isProcessingICCard = false; 
  });

  // 4. エラーイベント (HCEエラーの抑制)
  reader.on('error', err => {
    if (err.message.includes('AID was not set')) {
      // HCEエラーを静かに抑制
    } else {
      // 💡 それ以外のエラーは表示
      console.error('Reader エラー:', err.message);
    }// if-else
  });

  reader.on('end', () => {
    console.log(`${reader.reader.name} が切断されました`);
  });
});

nfc.on('error', err => {
  console.error('NFC ライブラリエラー:', err);
});

// start
httpServer.listen(port, () =>
  console.log(`🚀 Server running: http://localhost:${port}`)
);