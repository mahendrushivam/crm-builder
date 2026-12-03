/**
 * TanStack Query hooks. Query keys live here so mutations can invalidate exactly what changed:
 * acknowledging on the detail page updates the list, the home page and the nav badge.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acknowledgeGuideline,
  archiveGuideline,
  deleteGuideline,
  listOwnerCandidates,
  getGuidelineAccess,
  unarchiveGuideline,
  getGuideline,
  getGuidelineSummary,
  compareVersions,
  listAcknowledgments,
  listGuidelineVersions,
  listGuidelines,
  type ListGuidelinesParams,
} from './guidelines';
import { listAuditLogs, type ListAuditLogsParams } from './auditLogs';
import { getCompany } from './companies';
import { listCategories } from './categories';
import { listTeam, type ListTeamParams } from './users';
import { listInvitations } from './invitations';
import { getAccessPreview, listGroups, listRoles, type AccessPreviewParams } from './groups';
import type { InvitationFilter } from '../types';

export const queryKeys = {
  guidelines: ['guidelines'] as const,
  guidelineList: (params: ListGuidelinesParams) => ['guidelines', 'list', params] as const,
  guideline: (id: number) => ['guidelines', 'detail', id] as const,
  guidelineVersions: (id: number) => ['guidelines', 'detail', id, 'versions'] as const,
  guidelineAcknowledgments: (id: number) =>
    ['guidelines', 'detail', id, 'acknowledgments'] as const,
  guidelineSummary: ['guidelines', 'summary'] as const,
  company: ['company'] as const,
  auditLogs: (params: ListAuditLogsParams) => ['auditLogs', params] as const,
  companyUsers: ['team', 'all'] as const,
  team: ['team'] as const,
  teamList: (params: ListTeamParams) => ['team', 'members', params] as const,
  invitations: (filter: InvitationFilter) => ['team', 'invitations', filter] as const,
  categories: ['guidelines', 'categories'] as const,
  ownerCandidates: (categoryId?: number) =>
    ['guidelines', 'ownerCandidates', categoryId ?? null] as const,
  guidelineAccess: (id: number) => ['guidelines', 'detail', id, 'access'] as const,
  groups: ['team', 'groups'] as const,
  roles: ['team', 'roles'] as const,
  accessPreview: (params: AccessPreviewParams) => ['team', 'accessPreview', params] as const,
  guidelineComparison: (id: number, from: number, to: number) =>
    ['guidelines', 'detail', id, 'compare', from, to] as const,
};

export function useGuidelines(params: ListGuidelinesParams) {
  return useQuery({
    queryKey: queryKeys.guidelineList(params),
    queryFn: () => listGuidelines(params),
    placeholderData: keepPreviousData,
  });
}

export function useGuideline(id: number) {
  return useQuery({
    queryKey: queryKeys.guideline(id),
    queryFn: () => getGuideline(id),
    enabled: Number.isInteger(id) && id > 0,
  });
}

export function useGuidelineVersions(id: number | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.guidelineVersions(id ?? 0),
    queryFn: () => listGuidelineVersions(id!),
    enabled: enabled && Boolean(id),
  });
}

export function useGuidelineAcknowledgments(id: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.guidelineAcknowledgments(id),
    queryFn: () => listAcknowledgments(id),
    enabled,
  });
}

export function useGuidelineSummary() {
  return useQuery({ queryKey: queryKeys.guidelineSummary, queryFn: getGuidelineSummary });
}

export function useCompany() {
  return useQuery({ queryKey: queryKeys.company, queryFn: getCompany, staleTime: 5 * 60_000 });
}

export function useAuditLogs(params: ListAuditLogsParams) {
  return useQuery({
    queryKey: queryKeys.auditLogs(params),
    queryFn: () => listAuditLogs(params),
    placeholderData: keepPreviousData,
  });
}

/** Everyone in the company (for filters). Needs team.view. */
export function useCompanyUsers(enabled = true) {
  return useQuery({
    queryKey: queryKeys.companyUsers,
    queryFn: () => listTeam({ pageSize: 100 }),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useTeam(params: ListTeamParams) {
  return useQuery({
    queryKey: queryKeys.teamList(params),
    queryFn: () => listTeam(params),
    placeholderData: keepPreviousData,
  });
}

export function useInvitations(filter: InvitationFilter, enabled = true) {
  return useQuery({
    queryKey: queryKeys.invitations(filter),
    queryFn: () => listInvitations(filter),
    enabled,
    placeholderData: keepPreviousData,
  });
}

/** Members or invitations changed: refetch the team page (and acknowledgment counts). */
export function useInvalidateTeam() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.team }),
      queryClient.invalidateQueries({ queryKey: queryKeys.guidelines }),
    ]);
}

/** Anything about guidelines changed: refetch lists, details, summary and badges. */
export function useInvalidateGuidelines() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.guidelines });
}

export function useAcknowledgeGuideline() {
  const invalidate = useInvalidateGuidelines();
  return useMutation({ mutationFn: acknowledgeGuideline, onSuccess: invalidate });
}

export function useDeleteGuideline() {
  const invalidate = useInvalidateGuidelines();
  return useMutation({ mutationFn: deleteGuideline, onSuccess: invalidate });
}

/** Categories live under the guidelines key, so any guideline change refreshes their counts too. */
export function useCategories() {
  return useQuery({ queryKey: queryKeys.categories, queryFn: listCategories });
}

export function useOwnerCandidates(enabled = true, categoryId?: number) {
  return useQuery({
    queryKey: queryKeys.ownerCandidates(categoryId),
    queryFn: () => listOwnerCandidates(categoryId),
    enabled,
  });
}

export function useGuidelineAccess(id: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.guidelineAccess(id),
    queryFn: () => getGuidelineAccess(id),
    enabled,
  });
}

/** Groups with members and the categories they open (team.view). */
export function useGroups(enabled = true) {
  return useQuery({ queryKey: queryKeys.groups, queryFn: listGroups, enabled });
}

export function useRoles(enabled = true) {
  return useQuery({ queryKey: queryKeys.roles, queryFn: listRoles, enabled, staleTime: 60_000 });
}

export function useAccessPreview(params: AccessPreviewParams | null) {
  return useQuery({
    queryKey: queryKeys.accessPreview(params ?? { userId: 0 }),
    queryFn: () => getAccessPreview(params!),
    enabled: params !== null,
    placeholderData: keepPreviousData,
  });
}

export function useArchiveGuideline() {
  const invalidate = useInvalidateGuidelines();
  return useMutation({ mutationFn: archiveGuideline, onSuccess: invalidate });
}

export function useUnarchiveGuideline() {
  const invalidate = useInvalidateGuidelines();
  return useMutation({ mutationFn: unarchiveGuideline, onSuccess: invalidate });
}

export function useVersionComparison(id: number, from: number | undefined, to: number | undefined) {
  return useQuery({
    queryKey: queryKeys.guidelineComparison(id, from ?? 0, to ?? 0),
    queryFn: () => compareVersions(id, from!, to!),
    enabled: Boolean(from && to && from !== to),
  });
}
