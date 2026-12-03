import { apiClient } from './client';
import type { Category, CategoryVisibility } from '../types';

export async function listCategories(): Promise<Category[]> {
  const { data } = await apiClient.get<Category[]>('/categories');
  return data;
}

export async function createCategory(name: string): Promise<Category> {
  const { data } = await apiClient.post<Category>('/categories', { name });
  return data;
}

export async function renameCategory(id: number, name: string): Promise<Category> {
  const { data } = await apiClient.patch<Category>(`/categories/${id}`, { name });
  return data;
}

export interface CategoryAccessChanges {
  visibility?: CategoryVisibility;
  accessGroupIds?: number[];
  editorGroupIds?: number[];
}

/** Who can see the category, and whose Editors can edit it (Admins). */
export async function updateCategoryAccess(
  id: number,
  changes: CategoryAccessChanges,
): Promise<void> {
  await apiClient.patch(`/categories/${id}`, changes);
}

export async function reorderCategories(ids: number[]): Promise<void> {
  await apiClient.put('/categories/order', { ids });
}

/** Deletes a category; guidelines in it move to `moveTo` (required if it isn't empty). */
export async function deleteCategory(id: number, moveTo?: number): Promise<void> {
  await apiClient.delete(`/categories/${id}`, { params: moveTo ? { moveTo } : undefined });
}
