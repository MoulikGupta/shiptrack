// The only place the frontend calls fetch (ARCHITECTURE.md §7.3).
const API_BASE = '/api';

/** Error thrown for every failed request, with the API's error fields. */
export class ApiError extends Error {
  constructor({ status, code, message, details = [], current }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.current = current; // 409 STALE_VERSION (A-03): the latest saved record
  }
}

// A-11: the access token (15 minutes) lives only in memory, never in localStorage, so it is gone when
// the tab closes and no stored copy can be read. The long-lived refresh token is an httpOnly cookie the
// page cannot read at all; the browser sends it to /api/auth/* by itself. Only AuthContext sets these.
let accessToken = null;
export function setAccessToken(token) {
  accessToken = token;
}

// AuthContext registers: renew() → Promise<boolean> (gets a new access token from the cookie) and
// expired() (the session is over: show the sign-in page).
let session = { renew: null, expired: null };
export function setSessionHandlers(handlers) {
  session = handlers ?? { renew: null, expired: null };
}

// These answer 401 for a wrong password or a dead cookie; renewing would not help.
const NO_RENEW_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

function buildUrl(path, query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, value);
    }
  }
  const search = params.toString();
  return `${API_BASE}${path}${search ? `?${search}` : ''}`;
}

/**
 * @param {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} method
 * @param {string} path e.g. '/shipments'
 * @param {{ body?: object|FormData, query?: object, download?: boolean, headers?: object }} [options]
 *   headers: extra request headers; undefined values are left out (e.g. no Idempotency-Key).
 *   body: sent as JSON, or as multipart form data when it is a FormData (file upload).
 *   download: the response is a file (e.g. the CSV export), not JSON.
 * @returns {Promise<object>} the parsed JSON body ({ data, meta? }); with download: { blob, fileName }
 */
export async function request(method, path, options = {}) {
  const response = await send(method, path, options);
  // An expired access token: renew it once from the refresh cookie and repeat the request.
  // The 401 means the server did nothing, so repeating a POST is safe.
  if (response.status === 401 && !NO_RENEW_PATHS.includes(path) && session.renew) {
    if (await session.renew()) {
      return readResponse(await send(method, path, options), options);
    }
    session.expired?.();
  }
  return readResponse(response, options);
}

async function send(method, path, { body, query, download = false, headers: extraHeaders = {} }) {
  const headers = { Accept: download ? '*/*' : 'application/json' };
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (value !== undefined) headers[name] = value;
  }
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  // A FormData body gets no Content-Type here: the browser sets multipart/form-data with its boundary.
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    return await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined || isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Cannot reach the server. Check your connection.',
    });
  }
}

async function readResponse(response, { download = false }) {
  if (!response.ok) {
    // Errors are JSON even for a download.
    const payload = await response.json().catch(() => null);
    const error = payload?.error ?? {};
    throw new ApiError({
      status: response.status,
      code: error.code ?? 'UNKNOWN_ERROR',
      message: error.message ?? 'Something went wrong. Please try again.',
      details: error.details,
      current: error.current,
    });
  }

  if (download) {
    return { blob: await response.blob(), fileName: fileNameFrom(response.headers.get('Content-Disposition')) };
  }
  return response.json().catch(() => null);
}

// 'attachment; filename="shipments-2026-12-21.csv"' -> 'shipments-2026-12-21.csv'
function fileNameFrom(contentDisposition) {
  return /filename="([^"]+)"/.exec(contentDisposition ?? '')?.[1] ?? 'download';
}
