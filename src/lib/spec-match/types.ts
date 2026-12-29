/** What the admin page receives from /api/admin/quote-match. */
import type { AttributeForCompat, CategoryForCompat, CompatRuleForEngine, ProductForCompat } from '../compat/types';
import type { MatchedLine } from './match';

export interface OfferedProduct extends ProductForCompat {
  /** Before GST. */
  pricePaise: number;
  /** How many make up what was asked for: 2 for "16GB" from two 8GB sticks. */
  units: number;
  differences: string[];
  unconfirmed: string[];
}

export type OfferedLine = Omit<MatchedLine, 'candidates'> & { candidates: OfferedProduct[] };

export interface MatchResponse {
  lines: OfferedLine[];
  notices: string[];
  /** Lines of the message nothing was recognised in. */
  ignored: string[];
  budgetPaise?: number;
  computers?: number;
  compat: { categories: CategoryForCompat[]; attributes: AttributeForCompat[]; rules: CompatRuleForEngine[] };
  brands: { id: string; name: string }[];
  /** The HSN code most products of a category carry. */
  hsnCodes: Record<string, string>;
  roundOff: boolean;
}
