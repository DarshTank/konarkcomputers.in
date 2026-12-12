/**
 * Shared by the server page and the client builder. The quote page renders the
 * first page of products on the server, so both sides must agree on the size,
 * or the client would immediately refetch and discard that work.
 */
export const PRODUCTS_PER_PAGE = 9;
