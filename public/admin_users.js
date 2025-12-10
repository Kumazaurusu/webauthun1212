// public/admin_users.js

async function loadUsers() {
    try {
        const res = await fetch('/admin/users');
        const data = await res.json();

        const tbody = document.querySelector('#userTable tbody');
        tbody.innerHTML = '';

        data.users.forEach(user => {
        const tr = document.createElement('tr');

        tr.innerHTML = `
            <td>${user.user_id}</td>
            <td>${user.user_name}</td>
            <td>${user.role}</td>
            <td>${user.webauthn_credential_id ? '登録済' : '未登録'}</td>
            <td>${user.bio_enabled ? '有効' : '無効'}</td>
        `;

        tbody.appendChild(tr);
        });

    } catch (e) {
        console.error('ユーザ一覧取得エラー:', e);
    }
}
  
loadUsers(); 