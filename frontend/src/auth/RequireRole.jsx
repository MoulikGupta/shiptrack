import { Outlet } from 'react-router-dom';
import ForbiddenPage from '../pages/ForbiddenPage';
import { useAuth } from './AuthContext';

/**
 * Shows the page only to the given role; anyone else gets a 403 page, never a blank screen (F-10).
 * The role comes from /auth/me (AuthContext), not from storage. The server checks again on every request.
 * @param {{ role: string }} props
 */
export default function RequireRole({ role }) {
  const { user } = useAuth();
  return user?.role === role ? <Outlet /> : <ForbiddenPage />;
}
