import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as authApi from '../api/auth';
import { clearToken, getToken, setToken, setUnauthorizedHandler } from '../api/client';
import { useToast } from '../toast/ToastContext';

// Who is signed in (F-01, ARCHITECTURE.md §7.2). The user (and so the role) always
// comes from the server — from the login response or /auth/me — never from storage.
const AuthContext = createContext(null);

const SESSION_EXPIRED = 'Session expired, please sign in again';

export function AuthProvider({ children }) {
  // 'checking' while a stored token is being verified on page load.
  const [status, setStatus] = useState(() => (getToken() ? 'checking' : 'signedOut'));
  const [user, setUser] = useState(null);
  const showToast = useToast();

  const endSession = useCallback(() => {
    clearToken();
    setUser(null);
    setStatus('signedOut');
  }, []);

  // A page refresh keeps the user signed in: verify the stored token once.
  useEffect(() => {
    if (!getToken()) {
      return undefined;
    }
    let cancelled = false;
    authApi
      .getCurrentUser()
      .then(({ data }) => {
        if (!cancelled) {
          setUser(data);
          setStatus('signedIn');
        }
      })
      .catch(() => {
        if (!cancelled) endSession();
      });
    return () => {
      cancelled = true;
    };
  }, [endSession]);

  // Any 401 later (expired token, deactivated user) ends the session; RequireAuth then
  // sends the user to /login?next=<current page> (journey J-6).
  useEffect(() => {
    setUnauthorizedHandler(() => {
      endSession();
      showToast(SESSION_EXPIRED);
    });
    return () => setUnauthorizedHandler(null);
  }, [endSession, showToast]);

  const login = useCallback(async (credentials) => {
    const { data } = await authApi.login(credentials);
    setToken(data.token);
    setUser(data.user);
    setStatus('signedIn');
    return data.user;
  }, []);

  const value = useMemo(() => ({ status, user, login, logout: endSession }), [status, user, login, endSession]);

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
