import { apiClient } from './client';
import type {
  GuidelineAccess,
  AcknowledgmentStatus,
  VersionComparison,
  Guideline,
  GuidelineDetail,
  GuidelineList,
  GuidelineSummary,
  GuidelineVersion,
} from '../types';

export interface ListGuidelinesParams {
  search?: string;
  page?: number;
  pageSize?: number;
  /** Only guidelines the current user hasn't acknowledged. */
  needsMyAck?: boolean;
  /** Only guidelines whose review date has passed. */
  reviewOverdue?: boolean;
  categoryId?: number;
  status?: 'published' | 'archived' | 'drafts';
  /** 'due' sorts by acknowledgment deadline (soonest first). */
  sort?: 'updated' | 'due';
}

export async function listGuidelines(params: ListGuidelinesParams = {}): Promise<GuidelineList> {
  const { needsMyAck, reviewOverdue, ...rest } = params;
  const { data } = await apiClient.get<GuidelineList>('/guidelines', {
    params: {
      ...rest,
      needsMyAck: needsMyAck ? 'true' : undefined,
      reviewOverdue: reviewOverdue ? 'true' : undefined,
    },
  });
  return data;
}

export async function getGuideline(id: number): Promise<GuidelineDetail> {
  const { data } = await apiClient.get<GuidelineDetail>(`/guidelines/${id}`);
  return data;
}

export async function getGuidelineSummary(): Promise<GuidelineSummary> {
  const { data } = await apiClient.get<GuidelineSummary>('/guidelines/summary');
  return data;
}

export async function uploadGuideline(
  title: string,
  description: string,
  file: File,
  reviewDate?: string,
  categoryId?: number,
  options: { publish?: boolean } = {},
): Promise<Guideline> {
  const formData = new FormData();
  formData.append('title', title);
  formData.append('description', description);
  formData.append('file', file);
  if (reviewDate) formData.append('reviewDate', reviewDate);
  if (categoryId) formData.append('categoryId', String(categoryId));
  if (options.publish === false) formData.append('publish', 'false');

  const { data } = await apiClient.post<Guideline>('/guidelines', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export interface GuidelineDetailsChanges {
  categoryId?: number;
  ownerId?: number;
}

export async function updateGuideline(
  id: number,
  title: string,
  description: string,
  reviewDate?: string,
  changes: GuidelineDetailsChanges = {},
): Promise<Guideline> {
  const { data } = await apiClient.patch<Guideline>(`/guidelines/${id}`, {
    title,
    description,
    reviewDate,
    ...changes,
  });
  return data;
}

export async function archiveGuideline(id: number): Promise<void> {
  await apiClient.post(`/guidelines/${id}/archive`);
}

export async function unarchiveGuideline(id: number): Promise<void> {
  await apiClient.post(`/guidelines/${id}/unarchive`);
}

export interface OwnerCandidate {
  id: number;
  email: string;
  name: string | null;
  role: string;
}

/** Admins, and Editors who can edit `categoryId` (when given). */
export async function listOwnerCandidates(categoryId?: number): Promise<OwnerCandidate[]> {
  const { data } = await apiClient.get<OwnerCandidate[]>('/guidelines/owner-candidates', {
    params: categoryId ? { categoryId } : undefined,
  });
  return data;
}

/** Who can see and edit a guideline, and why (Access tab). */
export async function getGuidelineAccess(id: number): Promise<GuidelineAccess> {
  const { data } = await apiClient.get<GuidelineAccess>(`/guidelines/${id}/access`);
  return data;
}

export async function deleteGuideline(id: number): Promise<void> {
  await apiClient.delete(`/guidelines/${id}`);
}

export async function uploadGuidelineVersion(
  id: number,
  file: File,
  title?: string,
  description?: string,
): Promise<Guideline> {
  const formData = new FormData();
  formData.append('file', file);
  if (title) formData.append('title', title);
  if (description) formData.append('description', description);

  const { data } = await apiClient.post<Guideline>(`/guidelines/${id}/versions`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function listGuidelineVersions(id: number): Promise<GuidelineVersion[]> {
  const { data } = await apiClient.get<GuidelineVersion[]>(`/guidelines/${id}/versions`);
  return data;
}

export function downloadGuidelineVersionUrl(guidelineId: number, versionId: number): string {
  return `/api/guidelines/${guidelineId}/versions/${versionId}/download`;
}

export async function acknowledgeGuideline(id: number): Promise<void> {
  await apiClient.post(`/guidelines/${id}/acknowledge`);
}

export async function listAcknowledgments(id: number): Promise<AcknowledgmentStatus[]> {
  const { data } = await apiClient.get<AcknowledgmentStatus[]>(`/guidelines/${id}/acknowledgments`);
  return data;
}

export function downloadGuidelineUrl(id: number): string {
  return `/api/guidelines/${id}/download`;
}

export function previewGuidelineUrl(id: number): string {
  return `/api/guidelines/${id}/preview`;
}

// ---- Version control (M3) ----

export interface DraftInput {
  file?: File;
  title?: string;
  description?: string;
  changeSummary?: string;
  changeType?: 'minor' | 'material';
}

/** Starts the draft, or replaces its file and/or details. */
export async function saveDraft(id: number, input: DraftInput): Promise<GuidelineVersion> {
  const formData = new FormData();
  if (input.file) formData.append('file', input.file);
  if (input.title) formData.append('title', input.title);
  if (input.description !== undefined) formData.append('description', input.description);
  if (input.changeSummary !== undefined) formData.append('changeSummary', input.changeSummary);
  if (input.changeType) formData.append('changeType', input.changeType);

  if (!input.file) {
    const { file: _file, ...fields } = input;
    const { data } = await apiClient.patch<GuidelineVersion>(`/guidelines/${id}/drafts`, fields);
    return data;
  }
  const { data } = await apiClient.post<GuidelineVersion>(`/guidelines/${id}/drafts`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function discardDraft(id: number): Promise<void> {
  await apiClient.delete(`/guidelines/${id}/drafts`);
}

export interface PublishInput {
  changeSummary?: string;
  changeType?: 'minor' | 'material';
  /** The version you started from; the server refuses (409) if someone published since. */
  baseVersionId?: number | null;
  ackDueDate?: string;
  notify?: boolean;
}

export async function publishDraft(
  id: number,
  input: PublishInput,
): Promise<{ guideline: Guideline; version: GuidelineVersion; notified: number }> {
  const { data } = await apiClient.post(`/guidelines/${id}/publish`, {
    ...input,
    baseVersionId: input.baseVersionId ?? undefined,
  });
  return data;
}

export async function restoreVersion(
  id: number,
  versionId: number,
  replaceDraft = false,
): Promise<GuidelineVersion> {
  const { data } = await apiClient.post<GuidelineVersion>(
    `/guidelines/${id}/versions/${versionId}/restore`,
    {
      replaceDraft,
    },
  );
  return data;
}

export async function compareVersions(
  id: number,
  from: number,
  to: number,
): Promise<VersionComparison> {
  const { data } = await apiClient.get<VersionComparison>(`/guidelines/${id}/compare`, {
    params: { from, to },
  });
  return data;
}

export function previewGuidelineVersionUrl(guidelineId: number, versionId: number): string {
  return `/api/guidelines/${guidelineId}/versions/${versionId}/preview`;
}
