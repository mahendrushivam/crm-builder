import { apiClient } from './client';
import type { AuthUser } from '../types';

export async function register(
  companyName: string,
  email: string,
  password: string,
  name?: string,
): Promise<AuthUser> {
  const { data } = await apiClient.post<AuthUser>('/auth/register', {
    companyName,
    email,
    password,
    ...(name ? { name } : {}),
  });
  return data;
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const { data } = await apiClient.post<AuthUser>('/auth/login', { email, password });
  return data;
}

export async function logout(): Promise<void> {
  await apiClient.post('/auth/logout');
}

export async function me(): Promise<AuthUser> {
  const { data } = await apiClient.get<AuthUser>('/auth/me');
  return data;
}

export async function forgotPassword(email: string): Promise<void> {
  await apiClient.post('/auth/forgot-password', { email });
}

export async function resetPassword(token: string, password: string): Promise<void> {
  await apiClient.post('/auth/reset-password', { token, password });
}

export interface UpdateProfilePayload {
  /** Needed to change the email or password, not the name. */
  currentPassword?: string;
  name?: string;
  email?: string;
  newPassword?: string;
}

export async function updateProfile(payload: UpdateProfilePayload): Promise<AuthUser> {
  const { data } = await apiClient.patch<AuthUser>('/auth/me', payload);
  return data;
}
