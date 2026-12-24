import { Outlet } from 'react-router-dom';
import ForbiddenPage from '../pages/ForbiddenPage';
import { useAuth } from './AuthContext';

/**
 * Shows the page only to the given role; anyone else gets a 403 page, never a blank screen (F-10).
 * The role comes from /auth/me (AuthContext), not from storage. The server checks again on every request.
 * @param {{ role?: string, roles?: string[] }} props one role, or a list of allowed roles
 */
export default function RequireRole({ role, roles = [role] }) {
  const { user } = useAuth();
  return roles.includes(user?.role) ? <Outlet /> : <ForbiddenPage />;
}
