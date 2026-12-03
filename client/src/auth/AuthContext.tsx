import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { message } from 'antd';
import * as authApi from '../api/auth';
import * as invitationsApi from '../api/invitations';
import { apiClient } from '../api/client';
import type { AuthUser } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (companyName: string, email: string, password: string, name?: string) => Promise<void>;
  /** Accepts an invitation: creates the account and signs in as it. */
  acceptInvitation: (token: string, name: string, password: string) => Promise<void>;
  /** Replace the signed-in user after a profile change. */
  updateUser: (user: AuthUser) => void;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please log in again.';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  // Read by the 401 interceptor, which is registered once and must see the latest user.
  const userRef = useRef<AuthUser | null>(null);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // Optional so the provider also works in isolation (e.g. unit tests without a QueryClient).
  const queryClient = useContext(QueryClientContext);
  // Never let one user's cached data survive into another user's session.
  const clearCache = useCallback(() => queryClient?.clear(), [queryClient]);

  useEffect(() => {
    authApi
      .me()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  // If any API call comes back 401 while we think we're signed in, the session has expired or
  // been revoked (e.g. the user was removed). Sign out locally; ProtectedRoute redirects to login.
  useEffect(() => {
    const interceptor = apiClient.interceptors.response.use(undefined, (error) => {
      const status = error?.response?.status;
      const url: string = error?.config?.url ?? '';
      if (status === 401 && !url.startsWith('/auth/') && userRef.current) {
        userRef.current = null;
        setUser(null);
        clearCache();
        message.warning(SESSION_EXPIRED_MESSAGE);
      }
      return Promise.reject(error);
    });
    return () => apiClient.interceptors.response.eject(interceptor);
  }, [clearCache]);

  async function login(email: string, password: string) {
    const loggedInUser = await authApi.login(email, password);
    clearCache();
    setUser(loggedInUser);
  }

  async function register(companyName: string, email: string, password: string, name?: string) {
    const registeredUser = await authApi.register(companyName, email, password, name);
    clearCache();
    setUser(registeredUser);
  }

  async function acceptInvitation(token: string, name: string, password: string) {
    const newUser = await invitationsApi.acceptInvitation(token, name, password);
    clearCache();
    setUser(newUser);
  }

  async function logout() {
    await authApi.logout();
    clearCache();
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{ user, loading, login, register, acceptInvitation, updateUser: setUser, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}
