/**
 * Record types for the Konark Computers quotation system.
 *
 * Monetary convention:
 *   - Money is stored as INTEGER PAISE (1 rupee = 100 paise). NEVER use floats.
 *   - GST rate stored as basis points (BPS): 1800 = 18%.
 */

// ---------------------------------------------------------------------------
// Timestamps
// ---------------------------------------------------------------------------

/** A point in time as stored in records: seconds + nanoseconds since the epoch. */
export type StoredTimestamp = { seconds: number; nanoseconds: number };

// ---------------------------------------------------------------------------
// Category
// ---------------------------------------------------------------------------

/**
 * Image shown for a category. `upload` images live in Vercel Blob and keep the
 * pathname so they can be deleted; `link` images are an external URL the admin
 * pasted, which Next cannot optimise and so is rendered as-is.
 */
export interface CategoryImage {
  url: string;
  source: 'upload' | 'link';
  pathname?: string;
  alt?: string;
  updatedAt?: StoredTimestamp;
  updatedBy?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  parentId?: string;
  sortOrder: number;
  productCount?: number;
  isActive: boolean;
  deviceScope: 'desktop' | 'laptop' | 'both';
  iconKey: string; // Lucide icon name
  description?: string;
  group?: string;
  image?: CategoryImage;
  defaultGstRateBps?: number;
  defaultHsnCode?: string;
  createdAt?: StoredTimestamp;
  updatedAt?: StoredTimestamp;
}

// ---------------------------------------------------------------------------
// Brand
// ---------------------------------------------------------------------------

export interface Brand {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  logoImage?: ProductImage;
  createdAt?: StoredTimestamp;
  updatedAt?: StoredTimestamp;
}

// ---------------------------------------------------------------------------
// Attribute Definitions
// ---------------------------------------------------------------------------

export type AttributeType = 'enum' | 'number' | 'boolean' | 'text' | 'multi';

export interface AttributeDefinition {
  id: string;
  categoryId: string;
  key: string;
  label: string;
  type: AttributeType;
  options: string[]; // for enum/multi types
  unit?: string; // e.g. "GB", "MHz", "W", "mm"
  filterable: boolean;
  compatKey: boolean; // used in compatibility engine
  displayOrder: number;
  required: boolean;
  createdAt?: StoredTimestamp;
  updatedAt?: StoredTimestamp;
}

// ---------------------------------------------------------------------------
// Product Image
// ---------------------------------------------------------------------------

export interface ProductImage {
  id: string;
  url: string;
  pathname: string; // Vercel Blob pathname
  alt: string;
  isPrimary: boolean;
  sortOrder: number;
  width?: number;
  height?: number;
  contentType: string;
  sizeBytes: number;
  uploadedAt: StoredTimestamp;
  uploadedBy: string;
}

// ---------------------------------------------------------------------------
// Product
// ---------------------------------------------------------------------------

export type ProductCondition = 'original' | 'compatible' | 'new' | 'refurbished';
export type StockStatus = 'in_stock' | 'low' | 'out_of_stock' | 'on_order';

export interface ProductPricing {
  /** Selling price before GST, in integer paise: cost price + profit. */
  pricePaise: number;
  /** What the shop pays, before GST. Admin only: see customerProduct(). */
  costPaise?: number;
  /** Profit added to the cost price, e.g. 1000 = 10%. Admin only. */
  profitBps?: number;
  /** Price rounded up to a full rupee. Admin only. */
  roundUp?: boolean;
  priceIncludesGst: boolean;
  gstRateBps: number; // basis points, e.g. 1800 = 18%
  hsnCode: string;
  priceSet?: boolean;
}

export interface ProductStock {
  status: StockStatus;
  qty?: number;
}

export interface ProductCompat {
  deviceType?: 'desktop' | 'laptop' | 'both';
  compatibleBrands?: string[]; // lowercase
  compatibleModels?: string[]; // lowercase tokens
  [key: string]: unknown; // dynamic compat keys from attributeDefinitions
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  slug: string;
  categoryId: string;
  brandId: string;
  brandName?: string;
  description: string;
  specs: Record<string, string | number | boolean | string[]>;
  compat: ProductCompat;
  condition: ProductCondition;
  warrantyMonths: number;
  pricing: ProductPricing;
  stock: ProductStock;
  images: ProductImage[];
  isActive: boolean;
  searchKeywords: string[];
  createdAt: StoredTimestamp;
  updatedAt: StoredTimestamp;
  createdBy: string;
  externalKey?: string;
  source?: {
    provider: 'pcpartpicker';
    rawName: string;
    priceUsd?: number;
    url?: string;
    scrapedAt: StoredTimestamp;
    lastSeenAt: StoredTimestamp;
    derivedFields: string[];
  };
  isPublished?: boolean;
  platform?: 'intel' | 'ryzen';
  buildEligible?: boolean;
  buildEligibleOverride?: boolean;
  /** Where the current price came from (shown in admin; never to customers). */
  priceSource?: ProductPriceSource;
}

/**
 * verified  = confirmed by the shop (admin "Mark verified")
 * reference = taken from a dated Indian retailer listing (retailer/url/checkedAt set)
 * estimate  = shop estimate, not yet confirmed
 * unpriced  = no Indian price known; product must stay unpublished
 */
export type PriceConfidence = 'verified' | 'reference' | 'estimate' | 'unpriced';

export interface ProductPriceSource {
  confidence: PriceConfidence;
  retailer?: string;
  url?: string;
  checkedAt?: StoredTimestamp;
  note?: string;
  /** Converted US price kept for reference only (ALL-latest source). */
  usPriceInrPaise?: number;
}

// ---------------------------------------------------------------------------
// Service Item
// ---------------------------------------------------------------------------

export interface ServiceItem {
  id: string;
  name: string;
  sacCode: string; // SAC code e.g. "998713"
  pricePaise: number;
  priceIncludesGst: boolean;
  gstRateBps: number;
  isActive: boolean;
  autoAddToBuilds?: boolean;
  createdAt?: StoredTimestamp;
  updatedAt?: StoredTimestamp;
}

// ---------------------------------------------------------------------------
// Compatibility Rules
// ---------------------------------------------------------------------------

export type ConstraintOperator = 'eq' | 'in' | 'intersects' | 'lte' | 'gte';
export type ConstraintSeverity = 'block' | 'warn';

export interface CompatConstraint {
  sourceField: string;
  targetField: string;
  operator: ConstraintOperator;
}

export interface CompatibilityRule {
  id: string;
  sourceCategoryId: string;
  targetCategoryId: string;
  constraints: CompatConstraint[];
  severity: ConstraintSeverity;
  message: string;
  isActive: boolean;
  createdAt?: StoredTimestamp;
  updatedAt?: StoredTimestamp;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface TaxSettings {
  shopStateCode: number; // 24 for Gujarat
  defaultGstRateBps: number; // 1800 = 18%
  displayMode: 'inclusive' | 'exclusive';
  roundOff: boolean;
  quoteValidityDays: number;
}

export interface CompanySettings {
  legalName: string;
  address: string;
  phone: string;
  email: string;
  bankName?: string;
  bankAccountNo?: string;
  bankIfsc?: string;
  upiId?: string;
  termsAndConditions: string;
  footerNote: string;
}

export interface QuoteSettings {
  enabled: boolean; // Controls whether /quote is accessible and visible in navbar
  updatedAt?: StoredTimestamp;
  updatedBy?: string;
}

// ---------------------------------------------------------------------------
// Quote
// ---------------------------------------------------------------------------

export type QuoteStatus = 'new' | 'contacted' | 'converted' | 'expired' | 'cancelled';

export interface QuoteCustomer {
  name: string;
  phone: string;
  email?: string;
  city?: string;
  stateCode: number; // GST state code
  stateName: string;
  company?: string;
  gstin?: string;
}

export interface QuoteItemSnapshot {
  productId: string;
  sku: string;
  name: string;
  imageUrl?: string;
  /** Category of the product, used to fall back to the category image.
      Absent on service lines and on quotes issued before this was stored. */
  categoryId?: string;
  categoryName: string;
  brandName: string;
  specsSummary: string;
  condition: ProductCondition;
  warrantyMonths: number;
  qty: number;
  unitPricePaise: number;
  priceIncludesGst: boolean;
  gstRateBps: number;
  hsnCode: string;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
}

export interface QuoteTotals {
  subtotalPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
}

/** What the shop would bill, for the admin panel only. Never sent to customers. */
export interface QuoteAdminPricing {
  /** Hardware before GST: the customer's estimate, before its round-off. */
  hardwarePaise: number;
  /** Services that apply to this quote, before GST. Empty when none do. */
  services: { name: string; amountPaise: number }[];
  gstPaise: number;
  gstType: 'CGST + SGST' | 'IGST';
  roundOffPaise: number;
  finalTotalPaise: number;
}

export interface QuoteDeviceContext {
  deviceType?: 'desktop' | 'laptop';
  brand?: string;
  model?: string;
}

export interface QuoteSwapSnapshot {
  originalProductId: string;
  replacementProductId: string;
  replacementName: string;
  selectedAt: StoredTimestamp;
}

export interface QuoteStatusEntry {
  status: QuoteStatus;
  timestamp: StoredTimestamp;
  changedBy?: string;
  note?: string;
}

export interface Quote {
  id: string;
  quoteNumber: string; // KQ-{YYYY}-{0001}
  publicToken: string; // unguessable token for public access
  status: QuoteStatus;
  customer: QuoteCustomer;
  items: QuoteItemSnapshot[];
  /**
   * 'hardware-only': items and totals are before GST and without services.
   * Absent on quotes issued before that change: their stored totals include
   * both, and toCustomerQuote() takes them out before a customer sees them.
   */
  pricingBasis?: 'hardware-only';
  /** Set on hardware-only quotes. Strip before returning a quote publicly. */
  adminPricing?: QuoteAdminPricing;
  /** Service lines billed on older quotes only. */
  serviceItems?: QuoteItemSnapshot[];
  taxSnapshot: TaxSettings;
  companySnapshot: CompanySettings;
  totals: QuoteTotals;
  deviceContext?: QuoteDeviceContext;
  buildContext?: {
    platform: 'intel' | 'ryzen';
    budgetPaise: number;
    profileId?: string;
    baseBuildTotalPaise: number;
    overBudget: boolean;
    catalogVersion?: string;
    selectedSwaps?: QuoteSwapSnapshot[];
  };
  catalogVersion?: string;
  selectedSwaps?: QuoteSwapSnapshot[];
  warnings: string[];
  validUntil: StoredTimestamp;
  pdfBlobPathname?: string;
  notes?: string; // customer notes
  internalNotes?: string; // admin notes
  createdAt: StoredTimestamp;
  statusHistory: QuoteStatusEntry[];
}

export interface SliderConfig {
  minPaise: number;
  maxPaise: number;
  stepPaise: number;
  presetsPaise: number[];
}

export interface BuildProfile {
  id: string;
  name: string;
  tier: number;
  isActive: boolean;
  minBudgetPaise: number;
  maxBudgetPaise: number;
  shares: Record<string, number>;
  required: string[];
  optional: string[];
  minSpecs: Record<string, Record<string, number | string>>;
}

export interface BuildConfig {
  platforms: { intel: SliderConfig; ryzen: SliderConfig };
  tolerancePct: number;
  stretchPct: number;
  maxBuildsShown: number;
  supportedSockets: { intel: string[]; ryzen: string[] };
  autoServiceItemIds: string[];
  requireGpuWhenNoIgpu: boolean;
}

// ---------------------------------------------------------------------------
// Counter
// ---------------------------------------------------------------------------

export interface QuoteCounter {
  currentYear: number;
  lastNumber: number;
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export interface AdminAuditEntry {
  id: string;
  who: string; // admin email
  action: string; // e.g. "update", "create", "delete"
  collection: string;
  docId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  timestamp: StoredTimestamp;
}

// ---------------------------------------------------------------------------
// Admin User
// ---------------------------------------------------------------------------

export type AdminRole = 'admin' | 'staff';

export interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  isActive: boolean;
  createdAt: StoredTimestamp;
  lastLoginAt?: StoredTimestamp;
}
