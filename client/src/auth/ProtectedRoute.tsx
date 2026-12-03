import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Spin } from 'antd';
import { useAuth } from './useAuth';
import type { AuthUser, Permission } from '../types';

export interface ProtectedRouteProps {
  roles?: Array<AuthUser['role']>;
  /** Required permission (preferred over roles). */
  permission?: Permission;
}

export function ProtectedRoute({ roles, permission }: ProtectedRouteProps) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spin size="large" aria-label="Loading" />
      </div>
    );
  }

  if (!user) {
    // Remember where the user was going, so login can send them back there.
    return (
      <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
    );
  }

  if (
    (roles && !roles.includes(user.role)) ||
    (permission && !user.permissions?.includes(permission))
  ) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
