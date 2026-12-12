/** Problem types offered by the quote page "Report a problem" form. */
export const ISSUE_CATEGORIES = [
  'Wrong price or product details',
  'Compatibility problem',
  'Page not working or showing an error',
  'Quotation email or PDF problem',
  'Suggestion',
  'Something else',
] as const;

export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];
