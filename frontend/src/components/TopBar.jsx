import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { isAdmin } from '../auth/roles';
import BrandMark from './BrandMark';
import GlobalSearch from './GlobalSearch';
import NotificationBell from './NotificationBell';
import ThemeToggle from './ThemeToggle';
import UserMenu from './UserMenu';

const NAV_LINKS = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/shipments', label: 'Shipments' },
  { to: '/insights', label: 'Insights' },
];
// Only admins see these links (F-02 acceptance, A-02); the routes themselves are guarded too.
const ADMIN_LINKS = [
  { to: '/users', label: 'Users' },
  { to: '/activity', label: 'Activity' },
  { to: '/partner-keys', label: 'API keys' }, // A-15; the path must not start with /api (proxied)
  { to: '/webhooks', label: 'Webhooks' }, // A-14
];

export default function TopBar() {
  const { user } = useAuth();

  return (
    <header className="topbar">
      <NavLink to="/dashboard" className="topbar__brand">
        <BrandMark />
        <span className="topbar__brand-text">ShipTrack</span>
      </NavLink>
      <nav className="topbar__nav" aria-label="Main">
        {[...NAV_LINKS, ...(isAdmin(user) ? ADMIN_LINKS : [])].map((link) => (
          <NavLink key={link.to} to={link.to} className="topbar__link">
            {link.label}
          </NavLink>
        ))}
      </nav>
      <div className="topbar__spacer" />
      <GlobalSearch />
      <ThemeToggle />
      <NotificationBell />
      <UserMenu />
    </header>
  );
}
