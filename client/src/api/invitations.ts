import { apiClient } from './client';
import type {
  AuthUser,
  InvitationFilter,
  InvitationList,
  InvitationLookup,
  InviteResponse,
  Role,
} from '../types';

export interface InvitePayload {
  emails: string[];
  role: Role;
  /** Groups they join when they accept. */
  groupIds?: number[];
  message?: string;
  /** Only check the addresses; nothing is created. */
  dryRun?: boolean;
  /** false = create one invitation without emailing it, and return its link. */
  send?: boolean;
}

export async function inviteMembers(payload: InvitePayload): Promise<InviteResponse> {
  const { data } = await apiClient.post<InviteResponse>('/invitations', payload);
  return data;
}

export async function listInvitations(filter: InvitationFilter = 'open'): Promise<InvitationList> {
  const { data } = await apiClient.get<InvitationList>('/invitations', { params: { filter } });
  return data;
}

/** Issues a new link and emails it; `email` corrects a mistyped address. */
export async function resendInvitation(id: number, email?: string): Promise<void> {
  await apiClient.post(`/invitations/${id}/resend`, email ? { email } : {});
}

/** A fresh link to share yourself. The previously emailed link stops working. */
export async function createInvitationLink(id: number): Promise<{ inviteUrl: string }> {
  const { data } = await apiClient.post<{ inviteUrl: string }>(`/invitations/${id}/link`);
  return data;
}

export async function revokeInvitation(id: number): Promise<void> {
  await apiClient.delete(`/invitations/${id}`);
}

export async function lookupInvitation(token: string): Promise<InvitationLookup> {
  const { data } = await apiClient.get<InvitationLookup>('/invitations/lookup', {
    params: { token },
  });
  return data;
}

export async function acceptInvitation(
  token: string,
  name: string,
  password: string,
): Promise<AuthUser> {
  const { data } = await apiClient.post<AuthUser>('/invitations/accept', { token, name, password });
  return data;
}

export async function declineInvitation(token: string): Promise<void> {
  await apiClient.post('/invitations/decline', { token });
}
