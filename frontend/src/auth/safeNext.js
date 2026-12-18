const DEFAULT_PAGE = '/dashboard';

/**
 * Where to go after signing in. Only same-site paths are allowed, so a link like
 * /login?next=https://evil.example cannot send the user to another site (F-01 §9).
 * @param {string|null} next the raw ?next= value
 */
export function safeNext(next) {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\') || next.startsWith('/login')) {
    return DEFAULT_PAGE;
  }
  return next;
}
