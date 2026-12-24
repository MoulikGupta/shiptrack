// The refresh-token cookie (A-11). httpOnly: page scripts cannot read it, so an XSS bug cannot steal it.
// Secure: HTTPS only (browsers treat http://localhost as secure, so development works).
// SameSite=Lax: not sent with a POST from another site. Path=/api/auth: sent only to the auth routes.
const REFRESH_COOKIE = 'shiptrack_refresh';
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
// 32 random bytes in base64url are always 43 characters from this set.
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/auth' };

function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: REFRESH_TTL_MS });
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, COOKIE_OPTIONS);
}

/**
 * Reads our cookie from the Cookie header (no cookie-parser dependency needed for one value).
 * @returns {string|null} the token, or null when missing or not in our format
 */
function readRefreshCookie(req) {
  for (const part of (req.get('cookie') ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === REFRESH_COOKIE) {
      const value = rest.join('=');
      return TOKEN_FORMAT.test(value) ? value : null;
    }
  }
  return null;
}

module.exports = { REFRESH_COOKIE, REFRESH_TTL_MS, setRefreshCookie, clearRefreshCookie, readRefreshCookie };
