import { apiClient } from './client';
import type { Company } from '../types';

export async function getCompany(): Promise<Company> {
  const { data } = await apiClient.get<Company>('/companies/me');
  return data;
}

export async function updateCompany(name: string): Promise<Company> {
  const { data } = await apiClient.patch<Company>('/companies/me', { name });
  return data;
}
