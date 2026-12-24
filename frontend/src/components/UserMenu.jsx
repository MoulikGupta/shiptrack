import { useCallback, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import { useDismiss } from '../hooks/useDismiss';

/** "Moulik Gupta" -> "MG", "admin" -> "A": first letters of the first and last word. */
export function initials(name) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase();
}

/**
 * Avatar with the user's initials (IMPLEMENTATION.md §7.1 UserMenu). Opens a small card with the
 * name, email, role and Sign out. Same disclosure pattern and dismiss rules as the bell.
 */
export default function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, containerRef, buttonRef, close);

  if (!user) return null;

  async function handleSignOut() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="user-menu" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        className="user-menu__avatar"
        aria-label={`Account: ${user.name}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        {initials(user.name)}
      </button>
      {open && (
        <div id={panelId} className="dropdown user-menu__panel" role="region" aria-label="Account">
          <p className="user-menu__name">{user.name}</p>
          {user.email && <p className="user-menu__email muted">{user.email}</p>}
          <p className="user-menu__role">
            Signed in as <span className={`role-badge role-badge--${user.role}`}>{ROLE_LABELS[user.role]}</span>
          </p>
          <Link to="/account/password" className="user-menu__link" onClick={close}>
            Change password
          </Link>
          <button type="button" className="button user-menu__signout" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
