import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as authApi from '../api/auth';
import { setAccessToken, setSessionHandlers } from '../api/client';
import { useToast } from '../toast/ToastContext';

// Who is signed in (F-01, ARCHITECTURE.md §7.2, A-11). The user (and so the role) always comes from
// the server. The access token is kept in memory only; a page load asks /auth/refresh, which uses
// the httpOnly cookie, to start again without typing the password.
const AuthContext = createContext(null);

const SESSION_EXPIRED = 'Session expired, please sign in again';
// Before A-11 the token was stored here; remove any copy left from an older version of the app.
const LEGACY_TOKEN_KEY = 'shiptrack.token';

export function AuthProvider({ children }) {
  // 'checking' while the refresh cookie is tried on page load.
  const [status, setStatus] = useState('checking');
  const [user, setUser] = useState(null);
  const showToast = useToast();
  // One renewal at a time: two at once would send the same refresh token twice, and the server
  // treats a reused token as stolen and ends the session.
  const renewing = useRef(null);

  const endSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus('signedOut');
  }, []);

  const startSession = useCallback(({ token, user: signedIn }) => {
    setAccessToken(token);
    setUser(signedIn);
    setStatus('signedIn');
  }, []);

  /** @returns {Promise<boolean>} true when a new access token was obtained */
  const renew = useCallback(() => {
    renewing.current ??= authApi
      .refresh()
      .then(({ data }) => {
        startSession(data);
        return true;
      })
      .catch(() => false)
      .finally(() => {
        renewing.current = null;
      });
    return renewing.current;
  }, [startSession]);

  // Page load: the cookie (if any) decides whether the user is still signed in.
  useEffect(() => {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    renew().then((renewed) => {
      if (!renewed) endSession();
    });
  }, [renew, endSession]);

  // A request answered 401: renew once and retry; if that fails the session is over and RequireAuth
  // sends the user to /login?next=<current page> (journey J-6).
  useEffect(() => {
    setSessionHandlers({
      renew,
      expired: () => {
        endSession();
        showToast(SESSION_EXPIRED);
      },
    });
    return () => setSessionHandlers(null);
  }, [renew, endSession, showToast]);

  const login = useCallback(
    async (credentials) => {
      const { data } = await authApi.login(credentials);
      startSession(data);
      return data.user;
    },
    [startSession],
  );

  // Sign-out also ends the session on the server; the page signs out even if that request fails.
  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Offline or server error: the cookie stays until it expires, but this page forgets the user.
    }
    endSession();
  }, [endSession]);

  const value = useMemo(() => ({ status, user, login, logout }), [status, user, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** @returns {{ status: 'checking'|'signedIn'|'signedOut', user: object|null, login: Function, logout: Function }} */
export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return auth;
}
