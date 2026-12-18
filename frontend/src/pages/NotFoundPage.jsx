import { Link } from 'react-router-dom';
import { usePageTitle } from '../hooks/usePageTitle';

export default function NotFoundPage() {
  usePageTitle('Page not found');

  return (
    <section className="card">
      <h1 className="page__title">Page not found</h1>
      <p className="muted">The page you opened does not exist or was moved.</p>
      <Link to="/dashboard">Go to the dashboard</Link>
    </section>
  );
}
