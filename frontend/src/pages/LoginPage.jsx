import { useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { safeNext } from '../auth/safeNext';
import IndiaMap from '../components/IndiaMap';
import BrandMark from '../components/BrandMark';
import FormField from '../components/FormField';
import { usePageTitle } from '../hooks/usePageTitle';

// Field rules from IMPLEMENTATION.md F-01. The server checks them again; this is only for quick feedback.
const EMAIL_MAX = 254;
const PASSWORD_MAX = 128;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Errors whose server message is safe and useful to show as-is (bad input, wrong credentials,
// account locked for 15 minutes (A-11), rate limit).
const SHOW_SERVER_MESSAGE = [0, 400, 401, 423, 429];
const GENERIC_ERROR = 'Could not sign in right now. Please try again.';

/** @returns {{ email?: string, password?: string }} one message per invalid field */
export function validateLogin({ email, password }) {
  const errors = {};
  const trimmedEmail = email.trim();
  if (!trimmedEmail) errors.email = 'Enter your email.';
  else if (trimmedEmail.length > EMAIL_MAX || !EMAIL_PATTERN.test(trimmedEmail))
    errors.email = 'Enter a valid email address.';
  // Password is NOT trimmed: spaces can be part of it.
  if (!password) errors.password = 'Enter your password.';
  else if (password.length > PASSWORD_MAX) errors.password = `Password must be at most ${PASSWORD_MAX} characters.`;
  return errors;
}

/**
 * Sign-in page (F-01, IMPLEMENTATION.md §7.2). On success the session is stored by
 * AuthContext and the user goes back to `?next=` (if it is a safe path) or the dashboard.
 */
export default function LoginPage() {
  usePageTitle('Sign in');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { status, login } = useAuth();
  const [values, setValues] = useState({ email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);

  const handleChange = (event) => setValues((previous) => ({ ...previous, [event.target.name]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validateLogin(values);
    setFieldErrors(errors);
    setFormError('');
    if (errors.email || errors.password) {
      // Focus the first invalid field (IMPLEMENTATION.md §7.5).
      (errors.email ? emailRef : passwordRef).current.focus();
      return;
    }

    setSubmitting(true);
    try {
      await login({ email: values.email.trim().toLowerCase(), password: values.password });
      navigate(safeNext(searchParams.get('next')), { replace: true });
    } catch (error) {
      setFormError(SHOW_SERVER_MESSAGE.includes(error.status) ? error.message : GENERIC_ERROR);
      setSubmitting(false);
    }
  }

  // Already signed in (e.g. opened /login from a bookmark): nothing to do here.
  if (status === 'signedIn' && !submitting) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="login">
      {/* Decorative; hidden from screen readers because the page title already names the app. */}
      <div className="login__hero" aria-hidden="true">
        <span className="login__brand">
          <BrandMark />
          ShipTrack
        </span>
        <p className="login__headline">Every consignment, from pickup to doorstep.</p>
        {/* Outline only: hubs and shipments need a signed-in user. */}
        <div className="login__map">
          <IndiaMap hubs={[]} label="Map of India" />
        </div>
      </div>

      <main className="login__main">
        {/* noValidate: our own messages replace the browser's, so they look the same everywhere. */}
        <form className="login__form" onSubmit={handleSubmit} noValidate>
          <h1 className="page__title">Sign in</h1>
          <p className="muted">Use your work email to continue.</p>

          <FormField
            ref={emailRef}
            id="login-email"
            name="email"
            label="Email"
            type="email"
            autoComplete="username"
            value={values.email}
            onChange={handleChange}
            error={fieldErrors.email}
          />
          <FormField
            ref={passwordRef}
            id="login-password"
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            value={values.password}
            onChange={handleChange}
            error={fieldErrors.password}
          />

          {formError && (
            <p className="login__error" role="alert">
              {formError}
            </p>
          )}

          <button type="submit" className="button button--primary login__submit" disabled={submitting}>
            {submitting && <span className="spinner" aria-hidden="true" />}
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </main>
    </div>
  );
}
