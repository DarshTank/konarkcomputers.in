/**
 * Price disclaimer shown wherever a quotation price appears: the PC Builder,
 * the quotation page, the PDF and the email. Kept in one place so every
 * copy says the same thing. ASCII only: the PDF's standard fonts cannot
 * draw curly quotes or dashes.
 */
export const PRICE_NOTICE_TITLE = "Price note";

/** Full wording, for the quotation page, PDF and email. */
export const PRICE_NOTICE =
  "Hardware prices change daily with the market, so the final price may vary. " +
  "Please contact us to confirm the price and availability before you buy. " +
  "Terms & conditions apply.";

/** Short wording, for the PC Builder's total panel and the request form. */
export const PRICE_NOTICE_SHORT =
  "Hardware prices change daily, so the final price may vary. Call to confirm before you buy.";

/** What the estimate leaves out. Shown with every hardware-only price. */
export const CHARGES_NOTICE_TITLE = "GST & service charges";

/** Full wording, for the quotation page, PDF and email. */
export const CHARGES_NOTICE =
  "This is an estimate for the hardware parts only. GST will be charged extra. " +
  "Service charges, such as assembly or installation, will be added only if applicable.";

/** Short wording, for the PC Builder's total panel and the request form. */
export const CHARGES_NOTICE_SHORT =
  "Hardware estimate only. GST will be charged extra, and service charges will be added if applicable.";
