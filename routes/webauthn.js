// routes/webauthn.js
import express from 'express';
import base64url from 'base64url';
import crypto from 'crypto';
import { db } from '../db/connection.js';
import { authOnly } from '../middleware/auth.js';  // ここ修正

const router = express.Router();

// base64URL 正規化
const normalizeB64Url = (str = "") =>
  str.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");

const getRpId = (req) => (req.get("host") || "").split(":")[0];


// ------------------
// 登録チャレンジ
// ------------------
router.post('/regist-challenge', authOnly, async (req, res) => {
  const user_name = req.session.userName;
  if (!user_name) return res.status(400).json({ error: "ログインしてください" });

  const challenge = base64url(crypto.randomBytes(32));
  req.session.challenge = challenge;

  res.json({
    challenge,
    rp: { name: "出席管理システム", id: getRpId(req) },
    user: {
      id: base64url.encode(Buffer.from(String(req.session.userId))),
      name: user_name,
      displayName: user_name
    },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    timeout: 60000,
    authenticatorSelection: { userVerification: "preferred" }
  });
});


// ------------------
// 認証チャレンジ
// ------------------
router.post('/auth/challenge', authOnly, async (req, res) => {
  const user_name = req.session.userName;

  const [rows] = await db.query(
    'SELECT webauthn_credential_id FROM users WHERE user_name=? AND bio_enabled=1',
    [user_name]
  );

  if (!rows.length) return res.status(400).json({ error: "認証データなし" });

  const challenge = base64url(crypto.randomBytes(32));
  req.session.challenge = challenge;

  res.json({
    challenge,
    rpId: getRpId(req),
    timeout: 60000,
    allowCredentials: [
      { type: "public-key", id: base64url.encode(rows[0].webauthn_credential_id) }
    ],
    userVerification: "preferred"
  });
});


// ------------------
// 登録 verify
// ------------------
router.post('/regist-verify', authOnly, async (req, res) => {
  const user_name = req.session.userName;
  const { credential } = req.body;
  if (!credential || !user_name) return res.status(400).json({ error: "不正なリクエスト" });

  const clientData = JSON.parse(
    Buffer.from(credential.response.clientDataJSON, 'base64').toString()
  );

  if (normalizeB64Url(clientData.challenge) !== normalizeB64Url(req.session.challenge))
    return res.json({ success: false, error: "チャレンジ不一致" });

  const credentialIdBuffer = Buffer.from(credential.rawId, 'base64');

  await db.execute(
    'UPDATE users SET bio_enabled=1, webauthn_credential_id=? WHERE user_name=?',
    [credentialIdBuffer, user_name]
  );

  res.json({ success: true, redirect: "/index.html" });
});


// ------------------
// 認証 verify
// ------------------
router.post('/auth/verify', authOnly, async (req, res) => {
  const credential = req.body;

  const clientData = JSON.parse(
    Buffer.from(credential.response.clientDataJSON, 'base64').toString()
  );

  if (normalizeB64Url(clientData.challenge) !== normalizeB64Url(req.session.challenge))
    return res.json({ success: false, error: "チャレンジ不一致" });

  const credIdBuffer = Buffer.from(credential.rawId, 'base64');

  const [rows] = await db.query(
    'SELECT * FROM users WHERE webauthn_credential_id=? AND bio_enabled=1',
    [credIdBuffer]
  );

  if (!rows.length)
    return res.json({ success: false, error: "認証ユーザーなし" });

  const user = rows[0];

  // セッション維持（念のため上書き）
  req.session.userId = user.user_id;
  req.session.userName = user.user_name;
  req.session.role = user.role;

  res.json({ success: true, redirect: "/index.html" });
});

export default router;