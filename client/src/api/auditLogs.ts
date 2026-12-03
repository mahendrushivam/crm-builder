import { apiClient } from './client';
import type { ActivityType, AuditLogEntry, Paginated } from '../types';

export interface ListAuditLogsParams {
  page?: number;
  pageSize?: number;
  type?: ActivityType;
  userId?: number;
  /** ISO timestamp, inclusive. */
  from?: string;
  /** ISO timestamp, exclusive. */
  to?: string;
}

export async function listAuditLogs(
  params: ListAuditLogsParams = {},
): Promise<Paginated<AuditLogEntry>> {
  const { data } = await apiClient.get<Paginated<AuditLogEntry>>('/audit-logs', { params });
  return data;
}
