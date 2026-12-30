const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'erasmus_session';
const SESSION_TTL_DAYS = 7;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function isHttpsRequest(req) {
  if (!req) return false;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return proto === 'https' || Boolean(req.socket && req.socket.encrypted);
}

function buildSessionCookie(token, maxAgeSeconds, secure = false) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

async function createSession(db, userId, req) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400 * 1000).toISOString();
  await db.run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', [
    token,
    userId,
    expiresAt,
  ]);
  return {
    token,
    cookie: buildSessionCookie(token, SESSION_TTL_DAYS * 86400, isHttpsRequest(req)),
  };
}

async function clearSession(db, token, req) {
  if (token) {
    await db.run('DELETE FROM sessions WHERE token = ?', [token]);
  }
  return buildSessionCookie('', 0, isHttpsRequest(req));
}

async function getAuthenticatedUser(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const row = await db.get(
    `SELECT
      u.id, u.username, u.email, u.full_name, u.role, u.auth_provider,
      u.avatar_url, u.school_id, u.bio, u.is_approved, u.created_at,
      s.name AS school_name, c.name AS country_name, c.code AS country_code, c.flag_emoji AS country_flag,
      sess.expires_at
    FROM sessions sess
    JOIN users u ON u.id = sess.user_id
    LEFT JOIN schools s ON s.id = u.school_id
    LEFT JOIN countries c ON c.id = s.country_id
    WHERE sess.token = ?`,
    [token]
  );

  if (!row) return null;

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await db.run('DELETE FROM sessions WHERE token = ?', [token]);
    return null;
  }

  if (row.role === 'teacher' && !row.is_approved) {
    return null;
  }

  const { expires_at, ...user } = row;
  return { user, token };
}

module.exports = {
  SESSION_COOKIE_NAME,
  hashPassword,
  verifyPassword,
  createSession,
  clearSession,
  getAuthenticatedUser,
  parseCookies,
};
