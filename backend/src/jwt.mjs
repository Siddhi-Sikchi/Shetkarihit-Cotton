import crypto from 'node:crypto';

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (value, secret) => crypto.createHmac('sha256', secret).update(value).digest('base64url');

export function createJwt(subject, secret, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ ...extra, sub: subject, iat: now, exp: now + 30 * 86400, jti: crypto.randomUUID() });
  const value = `${header}.${payload}`;
  return `${value}.${sign(value, secret)}`;
}

export function readJwt(token, secret) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  const value = `${parts[0]}.${parts[1]}`;
  const expected = Buffer.from(sign(value, secret));
  const provided = Buffer.from(parts[2]);
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (header.alg !== 'HS256' || header.typ !== 'JWT' || typeof payload.sub !== 'string' || typeof payload.jti !== 'string' || !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp) || payload.iat > now + 60 || payload.exp <= now || payload.exp - payload.iat > 30 * 86400) return null;
    return payload;
  } catch { return null; }
}

export function sessionCookie(req) {
  return /(?:^|;\s*)sh_session=([^;]+)(?:;|$)/.exec(req.headers.cookie || '')?.[1] || null;
}
