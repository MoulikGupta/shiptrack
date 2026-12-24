import { Outlet } from 'react-router-dom';
import TopBar from './TopBar';
import { LiveUpdatesProvider } from '../live/LiveUpdatesContext';

export default function AppShell() {
  // Signed-in pages only: the live update stream (A-10) needs a session.
  return (
    <LiveUpdatesProvider>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <TopBar />
      <main id="main" className="shell__main" tabIndex={-1}>
        <Outlet />
      </main>
    </LiveUpdatesProvider>
  );
}
