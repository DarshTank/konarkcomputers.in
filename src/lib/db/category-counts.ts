import { callRpc } from './store';

export async function adjustCategoryProductCount(
  categoryId: string | undefined,
  delta: number
): Promise<void> {
  if (!categoryId || !delta) return;
  await callRpc('adjust_category_count', { p_id: categoryId, p_delta: delta });
}

export async function moveCategoryProduct(
  previousCategoryId: string | undefined,
  nextCategoryId: string | undefined
): Promise<void> {
  if (previousCategoryId === nextCategoryId) return;
  await adjustCategoryProductCount(previousCategoryId, -1);
  await adjustCategoryProductCount(nextCategoryId, 1);
}
