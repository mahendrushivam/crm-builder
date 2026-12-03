import { apiClient } from './client';
import type { Role, TeamList, TeamMember, UserStatus } from '../types';

export interface ListTeamParams {
  search?: string;
  groupId?: number;
  role?: Role;
  status?: UserStatus;
  page?: number;
  pageSize?: number;
}

export async function listTeam(params: ListTeamParams = {}): Promise<TeamList> {
  const { data } = await apiClient.get<TeamList>('/users', { params });
  return data;
}

export async function updateMember(
  id: number,
  changes: { role?: Role; name?: string },
): Promise<TeamMember> {
  const { data } = await apiClient.patch<TeamMember>(`/users/${id}`, changes);
  return data;
}

export async function deactivateMember(id: number): Promise<TeamMember> {
  const { data } = await apiClient.post<TeamMember>(`/users/${id}/deactivate`);
  return data;
}

export async function reactivateMember(id: number): Promise<TeamMember> {
  const { data } = await apiClient.post<TeamMember>(`/users/${id}/reactivate`);
  return data;
}

export async function sendPasswordReset(id: number): Promise<void> {
  await apiClient.post(`/users/${id}/password-reset`);
}

/** Replaces someone's groups. */
export async function setMemberGroups(id: number, groupIds: number[]): Promise<TeamMember> {
  const { data } = await apiClient.put<TeamMember>(`/users/${id}/groups`, { groupIds });
  return data;
}
