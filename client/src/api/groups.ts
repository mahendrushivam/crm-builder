import { apiClient } from './client';
import type { AccessPreview, Group, Role, RoleInfo } from '../types';

export async function listGroups(): Promise<Group[]> {
  const { data } = await apiClient.get<Group[]>('/groups');
  return data;
}

export async function createGroup(name: string, memberIds: number[] = []): Promise<{ id: number }> {
  const { data } = await apiClient.post<{ id: number }>('/groups', { name, memberIds });
  return data;
}

export async function updateGroup(
  id: number,
  changes: { name?: string; memberIds?: number[] },
): Promise<void> {
  await apiClient.patch(`/groups/${id}`, changes);
}

export async function deleteGroup(id: number): Promise<void> {
  await apiClient.delete(`/groups/${id}`);
}

export type AccessPreviewParams = { role: Role; groupIds: number[] } | { userId: number };

/** What someone with this role and these groups (or this person) would see and edit. */
export async function getAccessPreview(params: AccessPreviewParams): Promise<AccessPreview> {
  const query =
    'userId' in params
      ? { userId: params.userId }
      : { role: params.role, groupIds: params.groupIds.join(',') };
  const { data } = await apiClient.get<AccessPreview>('/groups/access-preview', { params: query });
  return data;
}

export async function listRoles(): Promise<RoleInfo[]> {
  const { data } = await apiClient.get<RoleInfo[]>('/roles');
  return data;
}
