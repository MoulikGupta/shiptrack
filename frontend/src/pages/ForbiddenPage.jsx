import { Link } from 'react-router-dom';
import { usePageTitle } from '../hooks/usePageTitle';

export default function ForbiddenPage() {
  usePageTitle('Not allowed');

  return (
    <section className="card">
      <h1 className="page__title">You do not have access to this page</h1>
      <p className="muted">Your role cannot open this page. Ask an admin if you think you need access.</p>
      <Link to="/dashboard">Go to the dashboard</Link>
    </section>
  );
}
