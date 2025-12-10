from smartcard.System import readers
from smartcard.util import toHexString
import time
import requests
import sys

# --- HCE 認識用 APDU 定数 (nfcTest.pyのものをそのまま使用) ---
SELECT_CMD = [
    0x00, 0xA4, 0x04, 0x00, 0x07,
    0xF0, 0x12, 0x34, 0x56, 0x78, 0x90, 0xFF
]

GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00] # ICカード検出用のコマンドは維持
AUTH_CMD = [0x00, 0x01, 0x00, 0x00, 0x10] 

# --- Node.js API サーバーのエンドポイント ---
# Node.jsサーバーにこれから追加するエンドポイントと一致させます
NODE_API_URL = "https://nonvitrified-travis-unincensed.ngrok-free.dev/api/nfc/hce-result"

# --- ユーティリティ関数 ---
def transmit_safe(conn, apdu):
    """APDUを送信し、エラー時はNoneを返す (元のnfcTest.pyロジック)"""
    try:
        data, sw1, sw2 = conn.transmit(apdu)
        return data, sw1, sw2
    except:
        return None, None, None

def detect_card(conn):
    """HCEかICカードかを判定 (元のnfcTest.pyロジック)"""
    # --- HCE SELECT 判定 ---
    data, sw1, sw2 = transmit_safe(conn, SELECT_CMD)
    # HCEの応答は不安定なため、元のコードの緩い判定 を維持
    if sw1 in [0x90, 0x6F, 0x00]: 
        return "HCE"

    # --- ICカード UID 判定 ---
    # ICカードかどうかの判定に成功すれば 'IC' を返す
    uid, sw1, sw2 = transmit_safe(conn, GET_UID) 
    if uid and sw1 == 0x90:
        return "IC"
    
    return None

def extract_userid(data):
    """HCE応答データからユーザーID (IDm) を抽出する (元のnfcTest.pyロジック)"""
    if data:
        return "".join(f"{b:02X}" for b in data)
    return None

def send_id_to_nodejs(idm):
    """取得したIDをNode.jsサーバーのAPIにPOSTする"""
    try:
        response = requests.post(NODE_API_URL, json={
            "idm": idm,
            "method": "HCE" # HCEであることを明示
        }, timeout=2)
        if response.status_code == 200:
            print(f"✅ Node.jsにHCE IDを送信成功: {idm}")
            return True
        else:
            print(f"❌ Node.jsへの送信失敗。ステータス: {response.status_code}")
            return False
    except requests.exceptions.ConnectionError:
        print(f"🚨 Node.jsサーバー ({NODE_API_URL}) に接続できません。Node.jsを起動してください。")
        return False
    except Exception as e:
        print(f"🚨 Node.jsへの通信中にエラー: {e}")
        return False


def main():
    rs = readers()
    if not rs:
        print("[DEBUG] リーダーが見つかりません。")
        return

    reader = rs[0]
    print(f"🟢 HCEモニター起動。リーダー: {reader} を監視します。")
    
    last_status = None # 前回カードがあったかどうか

    while True:
        conn = None
        try:
            # カードが検出されるまでブロック
            conn = reader.createConnection()
            conn.connect()
            
            # カードが初めて触れた瞬間だけ処理
            if last_status != "PRESENT":
                
                # 💡 ICカードとHCEの判定ロジック (元のロジックを流用)
                card_type = detect_card(conn) 

                if card_type == "HCE":
                    print("[DEBUG] HCEカードを検出。UserIDを取得します...")
                    
                    # 2. HCE AUTH (UserID 取得用) コマンドを送信
                    resp, sw1, sw2 = transmit_safe(conn, AUTH_CMD)

                    if sw1 == 0x90 and resp:
                        userid = extract_userid(resp)
                        if userid:
                            # 💡 取得したIDをNode.jsサーバーへ送信
                            idm = userid.upper()
                            send_id_to_nodejs(idm)
                        else:
                            print("❌ HCE：UserID 取得失敗（データ抽出エラー）")
                    else:
                        print(f"❌ HCE：UserID 取得失敗。SW: {sw1:02X}{sw2:02X}")
                        
                elif card_type == "IC":
                    # 💡 ICカード検出時もログを出すのみ (Node.js側のnfc-pcscが処理するため)
                    uid, sw1, sw2 = transmit_safe(conn, GET_UID)
                    if uid:
                        uid_hex = "".join(f"{b:02X}" for b in uid)
                        print(f"⚠️ ICカードが検出されました。IDm: {uid_hex} (Node.js側が処理中)")
                    else:
                         print("⚠️ ICカードが検出されましたが、IDm取得失敗。")

            last_status = "PRESENT"
            time.sleep(0.5) # ポーリング間隔

        except Exception as e:
            # 接続が切れた場合 (スマホを離した場合)
            if last_status == "PRESENT":
                print(f"[DEBUG] カードが取り外されました。")
            last_status = "ABSENT"
            time.sleep(0.5) # 再試行間隔

        finally:
            if conn:
                try:
                    conn.disconnect()
                except:
                    pass

if __name__ == '__main__':
    main()