import { Navigate, Route, Routes } from 'react-router-dom';
import RequireAuth from './auth/RequireAuth';
import RequireRole from './auth/RequireRole';
import { ROLES } from './auth/roles';
import AppShell from './components/AppShell';
import { HubsProvider } from './hubs/HubsContext';
import DashboardPage from './features/dashboard/DashboardPage';
import ShipmentsPage from './features/shipments/ShipmentsPage';
import UsersPage from './features/users/UsersPage';
import LoginPage from './pages/LoginPage';
import NotFoundPage from './pages/NotFoundPage';

// Route table from ARCHITECTURE.md §7.1.
// /login sits outside AppShell (no top bar) and outside RequireAuth (it is public).
export default function AppRoutes() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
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
          {/* Non-admins who type /users get a 403 page (F-10). */}
          <Route element={<RequireRole role={ROLES.ADMIN} />}>
            <Route path="users" element={<UsersPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
