import { Navigate, createBrowserRouter, type RouteObject } from 'react-router-dom';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { PATHS } from './layout/navigation';
import { AuditLogPage } from './pages/AuditLogPage';
import { ComparePage } from './pages/ComparePage';
import { CompanyPage } from './pages/CompanyPage';
import { DashboardLayout } from './pages/DashboardLayout';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { GuidelineDetailPage } from './pages/GuidelineDetailPage';
import { GuidelinesPage } from './pages/GuidelinesPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ProfilePage } from './pages/ProfilePage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { SignupPage } from './pages/SignupPage';
import { TeamPage } from './pages/TeamPage';
import { RolesAccessPage } from './pages/RolesAccessPage';
import { AcceptInvitePage } from './pages/AcceptInvitePage';

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  { path: '/signup', element: <SignupPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  // Public: the invitee has no account yet (mock 10).
  { path: '/invite/:token', element: <AcceptInvitePage /> },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <DashboardLayout />,
        children: [
          { path: PATHS.home, element: <HomePage /> },
          { path: PATHS.guidelines, element: <GuidelinesPage /> },
          { path: '/company/guidelines/:id', element: <GuidelineDetailPage /> },
          { path: '/company/guidelines/:id/compare', element: <ComparePage /> },
          { path: PATHS.profile, element: <ProfilePage /> },
          {
            element: <ProtectedRoute permission="team.view" />,
            children: [{ path: PATHS.team, element: <TeamPage /> }],
          },
          {
            element: <ProtectedRoute permission="categories.manage" />,
            children: [{ path: PATHS.access, element: <RolesAccessPage /> }],
          },
          {
            element: <ProtectedRoute permission="company.manage" />,
            children: [{ path: PATHS.settings, element: <CompanyPage /> }],
          },
          {
            element: <ProtectedRoute permission="activity.view" />,
            children: [{ path: PATHS.activity, element: <AuditLogPage /> }],
          },
          // Pre-M1 URLs keep working (bookmarks, emails).
          { path: '/guidelines', element: <Navigate to={PATHS.guidelines} replace /> },
          { path: '/users', element: <Navigate to={PATHS.team} replace /> },
          { path: '/company', element: <Navigate to={PATHS.settings} replace /> },
          { path: '/activity', element: <Navigate to={PATHS.activity} replace /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
