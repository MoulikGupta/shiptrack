import { Navigate, Route, Routes } from 'react-router-dom';
import RequireAuth from './auth/RequireAuth';
import RequireRole from './auth/RequireRole';
import { ROLES } from './auth/roles';
import AppShell from './components/AppShell';
import { HubsProvider } from './hubs/HubsContext';
import DashboardPage from './features/dashboard/DashboardPage';
import ShipmentsPage from './features/shipments/ShipmentsPage';
import UsersPage from './features/users/UsersPage';
import ActivityPage from './features/activity/ActivityPage';
import ApiKeysPage from './features/apiKeys/ApiKeysPage';
import WebhooksPage from './features/webhooks/WebhooksPage';
import ImportPage from './features/import/ImportPage';
import ChangePasswordPage from './features/account/ChangePasswordPage';
import InsightsPage from './features/insights/InsightsPage';
import LoginPage from './pages/LoginPage';
import NotFoundPage from './pages/NotFoundPage';
import TrackingPage from './pages/TrackingPage';

// Route table from ARCHITECTURE.md §7.1.
// /login sits outside AppShell (no top bar) and outside RequireAuth (it is public).
export default function AppRoutes() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      {/* Public: anyone with the code, no sign-in and no app navigation (A-05). */}
      <Route path="t/:code" element={<TrackingPage />} />
      <Route element={<RequireAuth />}>
        {/* Hubs are loaded once per sign-in and shared by the forms (E-01). */}
        <Route
          element={
            <HubsProvider>
              <AppShell />
            </HubsProvider>
          }
        >
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="shipments" element={<ShipmentsPage />} />
          <Route path="shipments/:id" element={<ShipmentsPage />} />
          <Route path="insights" element={<InsightsPage />} />
          <Route path="account/password" element={<ChangePasswordPage />} />
          {/* CSV import (A-06): admins and operators; a static path wins over shipments/:id. */}
          <Route element={<RequireRole roles={[ROLES.ADMIN, ROLES.OPERATOR]} />}>
            <Route path="shipments/import" element={<ImportPage />} />
          </Route>
          {/* Non-admins who type /users get a 403 page (F-10). */}
          <Route element={<RequireRole role={ROLES.ADMIN} />}>
            <Route path="users" element={<UsersPage />} />
            <Route path="activity" element={<ActivityPage />} />
            {/* Not "/api-keys": the dev proxy (and any "/api" prefix rule) would send it to the API. */}
            <Route path="partner-keys" element={<ApiKeysPage />} />
            <Route path="webhooks" element={<WebhooksPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
