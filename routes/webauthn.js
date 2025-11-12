// routes/webauthn.js
import express from 'express';
import crypto from 'crypto';
import base64url from 'base64url';
import { db } from '../db/connection.js';
import { normalizeB64Url, getRpId } from '../utils/webauthnUtils.js';

const router = express.Router();

// チャレンジ発行
router.post('/regist-challenge', async (req, res) => {
  const { user_name } = req.body;
  if (!user_name) return res.status(400).json({ error: 'ユーザー名が必要です' });

  const challenge = base64url(crypto.randomBytes(32));
  req.session.challenge = challenge;
  const rpId = getRpId(req);

  const publicKey = {
    challenge,
    rp: { name: '出席管理システム', id: rpId },
    user: { id: base64url.encode(crypto.randomBytes(16)), name: user_name, displayName: user_name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    timeout: 60000,
    attestation: 'direct',
    authenticatorSelection: { userVerification: 'preferred' }
  };

  res.json(publicKey);
});

// 登録検証
router.post('/regist-verify', async (req, res) => {
  const { user_name, credential } = req.body;
  if (!user_name || !credential) return res.status(400).json({ error: '不正なリクエスト' });

  try {
    const clientDataJSON = Buffer.from(credential.response.clientDataJSON, 'base64').toString();
    const clientData = JSON.parse(clientDataJSON);

    if (normalizeB64Url(clientData.challenge) !== normalizeB64Url(req.session.challenge))
      return res.json({ success: false, error: 'チャレンジ不一致' });

    const credentialIdBuffer = Buffer.from(credential.rawId, 'base64');
    const [exists] = await db.query('SELECT user_id FROM users WHERE user_name=?', [user_name]);

    if (exists.length === 0)
      await db.execute('INSERT INTO users (user_name, password, role, bio_enabled, webauthn_credential_id) VALUES (?, ?, ?, ?, ?)', [user_name, '', 'student', 1, credentialIdBuffer]);
    else
      await db.execute('UPDATE users SET bio_enabled=1, webauthn_credential_id=? WHERE user_name=?', [credentialIdBuffer, user_name]);

    res.json({ success: true });
  } catch (err) {
    res.json({ success: false, error: 'サーバーエラー' });
  }
});

export default router;