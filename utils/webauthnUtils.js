// utils/webauthnUtils.js
import base64url from 'base64url';

export const normalizeB64Url = (str = '') =>
  str.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');

export const getRpId = (req) => {
  const host = (req.get('host') || '').split(':')[0];
  return host || 'localhost';
};