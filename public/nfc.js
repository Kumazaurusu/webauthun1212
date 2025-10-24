// public/nfc.js
async function sendAttendance() {
    const data = {
        user_id: 1,       // 仮の学生ID
        group_id: 2,      // 受講クラスID
        method: "NFC",
        status: "出席"
    };

    const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    });

    const result = await res.json();
    alert(result.message || result.error);
}
  
document.addEventListener('DOMContentLoaded', () => {
document.getElementById('submitBtn').addEventListener('click', sendAttendance);
});
  