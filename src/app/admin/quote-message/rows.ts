import type { OfferedLine, OfferedProduct } from '@/lib/spec-match/types';

/** Something typed in by the admin because the shop does not list it. */
export interface CustomItem {
  name: string;
  categoryId?: string;
  /** Before GST. */
  unitPricePaise: number;
  gstRateBps: number;
  hsnCode: string;
  warrantyMonths: number;
}

/** One line of the quotation being made. */
export interface Row {
  id: string;
  /** What the customer asked for. Absent on rows the admin added. */
  line?: OfferedLine;
  product?: OfferedProduct;
  custom?: CustomItem;
  qty: number;
  /** The admin picked this product instead of the suggested one. */
  changed?: boolean;
}

export const MAX_QTY = 100;
export const clampQty = (qty: number) => Math.max(1, Math.min(MAX_QTY, Math.round(qty) || 1));

let added = 0;
export const newRowId = () => `added-${++added}`;

export function rowsFrom(lines: OfferedLine[]): Row[] {
  return lines.map((line) => {
    const product = line.candidates.find((candidate) => candidate.id === line.selectedId);
    return { id: line.id, line, product, qty: clampQty(line.qty * (product?.units ?? 1)) };
  });
}

export const unitPrice = (row: Row) => row.custom?.unitPricePaise ?? row.product?.pricePaise ?? 0;

export async function readJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || (response.status === 401 ? 'Your login has ended. Sign in again.' : 'Something went wrong. Please try again.'));
  return data as T;
}
export const messageOf = (error: unknown) =>
  error instanceof TypeError ? 'Check your internet connection and try again.' : error instanceof Error ? error.message : 'Something went wrong. Please try again.';
