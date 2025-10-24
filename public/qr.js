// public/qr.js
async function sendQRAttendance() {
    const data = {
        user_id: 1,
        group_id: 2,
        method: "QR",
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
document.getElementById('qrBtn').addEventListener('click', sendQRAttendance);
});
  