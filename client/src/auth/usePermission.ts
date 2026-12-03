import type { Feature, Permission } from '../types';
import { useAuth } from './useAuth';

/** Whether the signed-in user has a permission (UI hint only; the server enforces it). */
export function usePermission(permission: Permission): boolean {
  const { user } = useAuth();
  return Boolean(user?.permissions?.includes(permission));
}

/** Returns a checker, for components that need several permissions. */
export function useCan(): (permission: Permission) => boolean {
  const { user } = useAuth();
  return (permission) => Boolean(user?.permissions?.includes(permission));
}

/** Whether a rollout feature is on for the signed-in user's company (on unless the server says off). */
export function useFeature(feature: Feature): boolean {
  const { user } = useAuth();
  return user?.features?.[feature] !== false;
}
