// client.js (ブラウザ/Socket.IO対応)

// 💡 ngrok URLに変更
const WS_URL = 'https://loganiaceous-presufficient-aron.ngrok-free.dev'; // Socket.IOサーバーのURL
const statusDisplay = document.getElementById('status');
// 💡 ログインフォーム関連のDOM要素を新しい要素に置き換え
const authStatusDisplay = document.getElementById('auth-status');
const nfcPromptDisplay = document.getElementById('nfc-prompt');
const resultDisplay = document.getElementById('result-display');
const attendanceLog = document.getElementById('attendance-log');
// 紐付けボタン
const associateButton = document.getElementById('associate-nfc-btn');
const associateIcButton = document.getElementById('associate-ic-btn');
const associateHceButton = document.getElementById('associate-hce-btn');

let socket = null;
let currentAuthenticatedUserId = null; // 認証済みのユーザーIDを保持
let currentUnregisteredIdm = null;     // 紐付け確認中のIDmを保持

// 認証済みユーザー情報をExpress APIから取得
// ------------------------------------
async function fetchAuthenticatedUser() {
    try {
        // ExpressサーバーのAPIエンドポイントを叩いてユーザー情報を取得
        const response = await fetch('/api/user/info');
        // 認証ミドルウェアがリダイレクトした場合はスキップ
        if (!response.ok || response.redirected) {
            authStatusDisplay.innerHTML = `<span style="color: red;">❌ 認証情報がありません。ログインページへ移動してください。</span>`;
            return;
        }// if
        const data = await response.json();
        if (data.success) {
            currentAuthenticatedUserId = data.userId;
            authStatusDisplay.innerHTML = `認証済みユーザー: **${data.username}** (${data.userId})`;

            updateAssociationStatus(data.isCardAssociated, data.isPhoneAssociated);
        } else {
            authStatusDisplay.innerHTML = `<span style="color: red;">❌ 認証情報がありません。サーバーエラー: ${data.message}</span>`;
            console.error(data.message);
        }// if-else
    } catch (error) {
        console.error('認証情報取得エラー:', error);
        authStatusDisplay.innerHTML = `<span style="color: red;">🚨 サーバーとの通信エラー: ${error.message}</span>`;
    }// try-catch
}// fetchAuthenticatedUser

// 💡 IC/HCEの紐付け状態に応じてボタンの表示を更新する関数
function updateAssociationStatus(isCardAssociated, isPhoneAssociated) {
    if (associateIcButton) {
        // ICカードが未登録の場合のみボタンを表示/有効化
        associateIcButton.style.display = isCardAssociated ? 'none' : 'inline-block';
        associateIcButton.disabled = isCardAssociated; 
    }// if
    if (associateHceButton) {
        // HCEスマホが未登録の場合のみボタンを表示/有効化
        associateHceButton.style.display = isPhoneAssociated ? 'none' : 'inline-block';
        associateHceButton.disabled = isPhoneAssociated; 
    }// if
    // 💡 修正 2-2: nfcPromptDisplay の表示ロジックを追加
    if (isCardAssociated && isPhoneAssociated) {
        nfcPromptDisplay.innerHTML = '<span style="color: green;">✅ ICカードとスマホの両方が紐付け済みです。</span>';
    } else if (isCardAssociated) {
        nfcPromptDisplay.innerHTML = '<span style="color: orange;">✅ ICカードは紐付け済みです。スマホ(HCE)を登録できます。</span>';
    } else if (isPhoneAssociated) {
        nfcPromptDisplay.innerHTML = '<span style="color: orange;">✅ スマホ(HCE)は紐付け済みです。ICカードを登録できます。</span>';
    } else {
        nfcPromptDisplay.innerHTML = '<span style="color: blue;">💳 ICカードまたはスマホ(HCE)を登録してください。</span>';
    }// if-else
}// updateAssociationStatus

// ------------------------------------
// Socket.IO接続処理
// ------------------------------------
function connectSocketIO() {
    // socket が既に初期化されている場合は処理を中断し、重複登録を防ぐ
    if (socket) {
        console.log("Socket.IOは既に初期化済みのため、スキップします。");
        return; 
    }
    socket = io(WS_URL);
    socket.on('connect', () => {
        // 💡 ngrok URLに変更
        statusDisplay.textContent = '🟢 Socket.IO接続済み ( https://loganiaceous-presufficient-aron.ngrok-free.dev)';
        statusDisplay.style.color = 'green';   
        // 接続成功後、認証済みユーザー情報の取得を開始
        fetchAuthenticatedUser();
    });// 'connect'
    socket.on('disconnect', () => {
        statusDisplay.textContent = '🔴 Socket.IOが切断されました。サーバーを確認してください。';
        statusDisplay.style.color = 'red';
    });// 'disconnect'
    socket.on('connect_error', (error) => {
        console.error('Socket.IO接続エラー:', error);
        statusDisplay.textContent = '🚨 Socket.IO接続エラーが発生しました。';
        statusDisplay.style.color = 'red';
    });// 'connect_error'
    // サーバーからのカスタムイベントを受信
    socket.on('login_success', (data) => handleServerMessage(data));// 'login_success'
    // 💡初期履歴データを受信した時の処理
    socket.on('initial_attendance_log', (data) => {
        displayInitialAttendanceLog(data.log);
    });// 'initial_attendance_log'
    socket.on('updated_attendance_log', (data) => {
        // 💡 デバッグ用ログ: データ自体は使わず、イベント受信のみ確認
        console.log(`[Socket] updated_attendance_log を受信しました。(ログ数: ${data.log.length})`);
        // ログの配列全体を出力
        console.log(data.log);
        // displayInitialAttendanceLog(data.log); // 画面を再描画したい場合はこの行を使用
    });
    // サーバーからのカスタムイベントを受信 (新イベントを追加し、ログイン関連は削除)
    socket.on('ready_for_association', (data) => handleServerMessage('ready_for_association', data));
    socket.on('already_associated', (data) => handleServerMessage('already_associated', data));
    socket.on('association_success', (data) => handleServerMessage('association_success', data));
    socket.on('association_failure', (data) => handleServerMessage('association_failure', data));
    socket.on('attendance_success', (data) => handleServerMessage('attendance_success', data));
    socket.on('unregistered_card', (data) => handleServerMessage('unregistered_card', data));
    socket.on('unregistered_card_prompt', (data) => handleServerMessage('unregistered_card_prompt', data));
    socket.on('server_error', (data) => handleServerMessage('server_error', data));
    socket.on('status', (data) => handleServerMessage('status', data));

    // ICカード登録ボタンのイベントリスナー
    if (associateIcButton) {
        associateIcButton.addEventListener('click', () => {
            if (currentAuthenticatedUserId && socket) {
                nfcPromptDisplay.innerHTML = 'ICカードをかざして登録を完了してください...';
                // 💡 サーバーに 'IC' 登録をリクエスト
                socket.emit('authenticate', { userId: currentAuthenticatedUserId, type: 'IC' });
            } else {
                alert('ログインが必要です。');
            }// if-else
        });// 'click'
    }// associateIcButton

    // HCEスマホ登録ボタンのイベントリスナー
    if (associateHceButton) {
        associateHceButton.addEventListener('click', () => {
            if (currentAuthenticatedUserId && socket) {
                nfcPromptDisplay.innerHTML = 'スマホをかざして登録を完了してください (HCEを有効にしてください)...';
                // 💡 サーバーに 'HCE' 登録をリクエスト
                socket.emit('authenticate', { userId: currentAuthenticatedUserId, type: 'HCE' });
            } else {
                alert('ログインが必要です。');
            }// if-else
        });// 'click'
    }// associateHceButton
}

// ------------------------------------
// サーバーメッセージハンドラ
// ------------------------------------
function handleServerMessage(type, data) {
    console.log(`サーバーからメッセージを受信 (${type}):`, data);
    if (type === 'ready_for_association') {
        // 紐付け待機状態になったことを通知
        nfcPromptDisplay.innerHTML = `<span style="color: blue;">${data.message}</span>`;
        nfcPromptDisplay.style.borderColor = 'blue';
        resultDisplay.textContent = 'カードをかざしてください...'; // リセット
    } else if (type === 'already_associated') {
        // 既に紐付け済みで、待機状態にならないことを通知
        nfcPromptDisplay.innerHTML = `<span style="color: green;">✅ ${data.message}</span>`;
        nfcPromptDisplay.style.borderColor = 'green';
    } else if (type === 'association_success') {
        // 紐付け成功
        //resultDisplay.innerHTML = `<h3>✨ 紐付け完了</h3><p>${data.message}</p>IDm: ${data.idm}`;
        resultDisplay.innerHTML = `<h3 style="color: green;">✅ 紐付け成功</h3><p>${data.message}</p>IDm: ${data.idm}`;
        // 紐付け成功後、認証状態を更新して紐付け待機状態を終了
        fetchAuthenticatedUser(); 
    } else if (type === 'association_failure') {
        // 紐付け失敗/サーバーエラー
        resultDisplay.innerHTML = `<h3 style="color:red;">❌ 紐付け失敗</h3><p>${data.message}</p>`;
        fetchAuthenticatedUser(); // 状態をリセット
    } else if (type === 'attendance_success') {
        // 出席確認成功
        const successMessage = data.message;
        // 最新ステータス表示は更新
        resultDisplay.innerHTML = `<h3 style="color: green;">✅ 出席記録</h3><p>${successMessage}</p>`;
        // プロンプトをクリア
        nfcPromptDisplay.innerHTML = '';
        // 紐付け状態を更新するためにユーザー情報を再取得
        fetchAuthenticatedUser();
        // 履歴として attendanceLog の先頭に追加 (リアルタイム更新)
        if (attendanceLog) {
            // サーバーから受信したタイムスタンプ(ISO文字列)をミリ秒単位の数値に変換
            const timeMs = new Date(data.time).getTime(); 
            // 💡 logIdをミリ秒単位のタイムスタンプで生成
            const logId = `log-${data.userName}-${timeMs}`; 
            if (document.getElementById(logId)) {
                // 既に同じIDの要素が存在する場合はスキップ（重複）
                console.log(`ログ項目 (${logId}) は既に存在するためスキップします。`);
                return; // 💡 修正済み: break の代わりに return を使用
            }// if
            // 💡 リアルタイムデータも createLogItem で処理し、先頭に追加
            const logItem = createLogItem(data); // data には userName, time, status, method が含まれる
            // 💡 【重要】履歴の先頭に追加 (新しい記録を上にする)
            attendanceLog.prepend(logItem); 
        }// if
        
    } else if (type === 'unregistered_card_prompt') {
        // 紐付け可能なユーザーに対してのみ表示されるプロンプト
        currentUnregisteredIdm = data.idm;
        // 💡 修正: 紐付けタイプ (IC/HCE) をメッセージに含め、確認ボタンに渡す
        const confirmationType = data.type || 'IC'; 
        const confirmationText = confirmationType === 'HCE' ? 'スマホ(HCE)' : 'ICカード';
        nfcPromptDisplay.innerHTML = `
            <div style="color: red; font-weight: bold;">${data.message}</div>
            <div style="margin-top: 10px;">
                <button id="confirm-association-btn" data-type="${confirmationType}" style="padding: 5px 10px; background-color: #4CAF50; color: white; border: none; cursor: pointer;">
                    はい、この${confirmationText}を紐付けます
                </button>
                <button id="cancel-association-btn" style="padding: 5px 10px; background-color: #f44336; color: white; border: none; cursor: pointer; margin-left: 10px;">
                    いいえ、キャンセルします
                </button>
            </div>
        `;
        // 💡 修正 1: 紐付け確認ボタンのイベント処理
        document.getElementById('confirm-association-btn').onclick = (e) => {
            // 💡 クリックしたボタンの data-type 属性から登録タイプを取得
            const typeToRegister = e.target.getAttribute('data-type');
            // サーバーに紐付け確認メッセージを送信
            socket.emit('confirm_association', { 
                idm: currentUnregisteredIdm, 
                type: typeToRegister 
            });// 'confirm_association'
            nfcPromptDisplay.innerHTML = '<span style="color: #666;">紐付け処理中...</span>';
            // 💡 【重要】紐付け待機状態はサーバー側で解除されるため、ここではIDmのみクリア
            currentUnregisteredIdm = null; 
        };// 'confirm-association-btn'
        // 💡 修正 2: キャンセルボタンのイベント処理を追加
        document.getElementById('cancel-association-btn').onclick = () => {
            if (currentAuthenticatedUserId) {
                // 💡 サーバーにキャンセルを通知
                socket.emit('cancel_association', { userId: currentAuthenticatedUserId }); 
                // クライアント側で表示をリセット
                nfcPromptDisplay.innerHTML = '<span style="color: gray;">紐付けをキャンセルしました。</span>';
                currentUnregisteredIdm = null;
                // 紐付け状態を再取得してボタン表示を元に戻す
                fetchAuthenticatedUser(); 
            }// if
        };// 'cancel-association-btn'
    } else if (type === 'unregistered_card') {
        // 紐付け待機状態にないユーザーにも表示される一般的な未登録カード通知
        resultDisplay.innerHTML = `<h3 style="color:orange;">⚠️ 未登録カード</h3><p>${data.message}</p>`;
    } else if (type === 'server_error') {
        resultDisplay.innerHTML = `<h3 style="color:red;">🚨 サーバーエラー</h3><p>${data.message}</p>`;
    } else if (type === 'status') {
         console.log(data.message || 'サーバーの状態を受信しました。');
    }
}// handleServerMessage

// ------------------------------------
// 💡 過去の出席履歴をHTMLに表示する関数
// ------------------------------------
function displayInitialAttendanceLog(logEntries) {
    const attendanceLog = document.getElementById('attendance-log');
    if (!attendanceLog) return;
    // 既存のコンテンツをクリア (新しい履歴を追加する前に一度クリア)
    // ただし、サーバー再起動時にのみ呼ばれるので、基本は空
    attendanceLog.innerHTML = ''; 

    // 過去の履歴をループして表示 (サーバーから新しい順に受信)
    logEntries.forEach(entry => {
        const logItem = createLogItem(entry);
        // 新しい順に表示するために、新しい記録から上に表示 (prepend) しても良いですが、
        // サーバーから新しい順に取得し、そのまま追加 (append) すると、
        // 上から新しい順に表示されます。
        attendanceLog.appendChild(logItem); 
    });// entry
}// displayInitialAttendanceLog

// 💡 履歴アイテムのHTML要素を作成するヘルパー関数
function createLogItem(entry) {
    const logItem = document.createElement('div');
    logItem.className = 'attendance-log-item';
    // 💡 識別用のID属性を追加 (ユーザー名と時刻を結合)
    //const logId = `log-${entry.userName}-${entry.time.replace(/[^a-zA-Z0-9]/g, '')}`;
    //logItem.id = logId;
    const timeMs = new Date(entry.time).getTime(); // ミリ秒単位のUnixタイムスタンプ
    const logId = `log-${entry.userName}-${timeMs}`;
    logItem.id = logId;
    // 既にこの記録がDOMに存在するかチェック (重複防止)
    if (document.getElementById(logId)) {
        console.log(`[Socket] 記録 ${logId} は既にDOMに存在します。重複追加をスキップします。`);
        return;
    }
    const message = `ユーザー: ${entry.userName} (Status: ${entry.status}, Method: ${entry.method})`;
    logItem.innerHTML = `<p><strong>[${entry.time}]</strong> ${message}</p>`;
    return logItem;
}// createLogItem

// アプリケーション開始
document.addEventListener('DOMContentLoaded', connectSocketIO);