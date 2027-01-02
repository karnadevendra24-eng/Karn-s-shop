export type AdminRole =
  | 'MASTER_ADMIN'
  | 'ORDER_ADMIN'
  | 'PRODUCT_ADMIN'
  | 'SUPPORT_ADMIN'
  | 'CUSTOM_ADMIN';

export type AdminPermission =
  | 'VIEW_OVERVIEW'
  | 'MANAGE_PRODUCTS'
  | 'MANAGE_CLASSES'
  | 'MANAGE_COUPONS'
  | 'VIEW_ORDERS'
  | 'VERIFY_PAYMENTS'
  | 'MANAGE_UPI_SETTINGS'
  | 'MANAGE_CUSTOMERS'
  | 'MANAGE_ADMINS'
  | 'MANAGE_WEBSITE_SETTINGS'
  | 'VIEW_REPORTS'
  | 'VIEW_AUDIT_LOGS';

export const ALL_PERMISSIONS: AdminPermission[] = [
  'VIEW_OVERVIEW',
  'MANAGE_PRODUCTS',
  'MANAGE_CLASSES',
  'MANAGE_COUPONS',
  'VIEW_ORDERS',
  'VERIFY_PAYMENTS',
  'MANAGE_UPI_SETTINGS',
  'MANAGE_CUSTOMERS',
  'MANAGE_ADMINS',
  'MANAGE_WEBSITE_SETTINGS',
  'VIEW_REPORTS',
  'VIEW_AUDIT_LOGS',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  MASTER_ADMIN: [...ALL_PERMISSIONS],
  ORDER_ADMIN: ['VIEW_OVERVIEW', 'VIEW_ORDERS', 'VERIFY_PAYMENTS', 'VIEW_REPORTS'],
  PRODUCT_ADMIN: ['VIEW_OVERVIEW', 'MANAGE_PRODUCTS', 'MANAGE_CLASSES'],
  SUPPORT_ADMIN: ['VIEW_OVERVIEW', 'VIEW_ORDERS', 'MANAGE_CUSTOMERS'],
  CUSTOM_ADMIN: ['VIEW_OVERVIEW'],
};

export type OrderStatus =
  | 'AWAITING_PAYMENT'
  | 'PENDING_VERIFICATION'
  | 'PAID'
  | 'REJECTED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export type ProductStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type ProductType = 'EBOOK' | 'BUNDLE';
export type BundleType = 'DUO' | 'TRIO' | 'COMBO' | 'COMPLETE_SET' | 'CUSTOM';
export type CouponDiscountType = 'PERCENT' | 'FIXED';
export type CouponScope = 'ALL' | 'CLASSES' | 'PRODUCTS';
export type PaymentSubmissionStatus = 'PENDING_VERIFICATION' | 'APPROVED' | 'REJECTED';

export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  emailVerified: boolean;
  status: 'ACTIVE' | 'SUSPENDED';
  isAdmin: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  status: 'ACTIVE' | 'SUSPENDED';
  isAdmin: boolean;
  createdAt: string;
  lastLoginAt?: string;
  adminProfile?: PublicAdminProfile | null;
}

export interface AdminProfile {
  userId: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
  invitedByUserId?: string;
}

export interface PublicAdminProfile {
  userId: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoreClass {
  id: string;
  name: string;
  slug: string;
  description: string;
  enabled: boolean;
  sortOrder: number;
  isDemoSeed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSubject {
  id: string;
  name: string;
  slug: string;
  classId: string;
  enabled: boolean;
  isDemoSeed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductRecord {
  id: string;
  productType?: ProductType;
  bundleType?: BundleType | null;
  includedProductIds?: string[];
  title: string;
  slug: string;
  subtitle: string;
  classId: string;
  subjectId: string | null;
  category: string;
  description: string;
  highlights: string[];
  pageCount: number | null;
  language: string;
  priceInr: number;
  salePriceInr: number | null;
  status: ProductStatus;
  coverImageUrl: string;
  privatePdfKey: string | null;
  pdfOriginalName: string | null;
  pdfSizeBytes: number | null;
  isDemoSeed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IncludedProductSummary {
  id: string;
  title: string;
  classId: string;
  subjectId: string | null;
  category: string;
  priceInr: number;
  effectivePriceInr: number;
  coverImageUrl: string;
  hasPdfFile: boolean;
  status: ProductStatus;
}

export interface PublicProduct {
  id: string;
  productType: ProductType;
  bundleType: BundleType | null;
  includedProductIds: string[];
  includedProducts?: IncludedProductSummary[];
  combinedIndividualPriceInr?: number;
  savingsInr?: number;
  discountPercent?: number;
  title: string;
  slug: string;
  subtitle: string;
  classId: string;
  subjectId: string | null;
  category: string;
  description: string;
  highlights: string[];
  pageCount: number | null;
  language: string;
  priceInr: number;
  salePriceInr: number | null;
  effectivePriceInr: number;
  status: ProductStatus;
  coverImageUrl: string;
  hasPdfFile: boolean;
  pdfOriginalName: string | null;
  pdfSizeBytes: number | null;
  isDemoSeed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CouponRecord {
  id: string;
  code: string;
  description: string;
  discountType: CouponDiscountType;
  discountValue: number;
  scope: CouponScope;
  eligibleClassIds: string[];
  eligibleProductIds: string[];
  minCartAmountInr: number | null;
  maxDiscountInr: number | null;
  startAt: string | null;
  expiresAt: string | null;
  totalUsageLimit: number | null;
  perCustomerUsageLimit: number | null;
  usedCount: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CouponRedemptionRecord {
  id: string;
  couponId: string;
  couponCode: string;
  userId: string;
  orderId: string;
  discountInr: number;
  createdAt: string;
}

export interface OrderItemSnapshot {
  productId: string;
  title: string;
  productType: ProductType;
  bundleType: BundleType | null;
  classId: string;
  unitPriceInr: number;
  originalCombinedPriceInr?: number;
  quantity: number;
  includedProductIds: string[];
  includedTitles?: string[];
}

export interface CartItemRecord {
  productId: string;
  quantity: 1;
  addedAt: string;
}

export interface CartOverlap {
  type: 'BUNDLE_VS_INDIVIDUAL' | 'BUNDLE_VS_BUNDLE';
  sourceProductId: string;
  sourceTitle: string;
  sourceProductType: ProductType;
  conflictingProductId: string;
  conflictingTitle: string;
  conflictingProductType: ProductType;
  overlappingBookIds: string[];
  overlappingBookTitles: string[];
  message: string;
}

export interface OrderRecord {
  id: string;
  orderRef: string;
  userId: string;
  userEmail: string;
  productId: string;
  productTitle: string;
  classId: string;
  items?: OrderItemSnapshot[];
  entitledProductIds?: string[];
  subtotalInr: number;
  discountInr: number;
  finalAmountInr: number;
  couponId: string | null;
  couponCode: string | null;
  status: OrderStatus;
  paymentProvider: 'MANUAL_UPI' | 'GATEWAY';
  latestUtr: string | null;
  latestSubmissionId: string | null;
  adminNote: string | null;
  supportStatus: 'OPEN' | 'IN_REVIEW' | 'RESOLVED';
  supportNote: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
}

export interface PaymentSubmissionRecord {
  id: string;
  orderId: string;
  orderRef: string;
  userId: string;
  userEmail: string;
  productId: string;
  productTitle: string;
  amountInr: number;
  utr: string;
  payerNote: string;
  proofImageUrl: string | null;
  proofOriginalName: string | null;
  status: PaymentSubmissionStatus;
  decisionNote: string | null;
  reviewedByUserId: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface EntitlementRecord {
  id: string;
  userId: string;
  productId: string;
  orderId: string;
  orderRef: string;
  active: boolean;
  source: 'PURCHASE' | 'MANUAL_GRANT';
  grantedByUserId: string | null;
  revokedReason: string | null;
  grantedAt: string;
  updatedAt: string;
}

export interface DownloadLogRecord {
  id: string;
  userId: string;
  productId: string;
  entitlementId: string;
  ip: string;
  createdAt: string;
}

export interface StoreSettings {
  storeName: string;
  publisherName: string;
  tagline: string;
  supportEmail: string;
  supportPhone: string;
  supportHours: string;
  announcementBanner: string;
  requireEmailVerification: boolean;
  allowCouponStacking: boolean;
  upiId: string;
  payeeName: string;
  upiQrImageUrl: string | null;
  upiNotePrefix: string;
  upiDeepLinkEnabled: boolean;
  termsContent: string;
  privacyContent: string;
  refundContent: string;
  updatedAt: string;
}

export interface PublicStoreSettings {
  storeName: string;
  publisherName: string;
  tagline: string;
  supportEmail: string;
  supportPhone: string;
  supportHours: string;
  announcementBanner: string;
  requireEmailVerification: boolean;
  upiId: string;
  payeeName: string;
  upiQrImageUrl: string | null;
  upiNotePrefix: string;
  upiDeepLinkEnabled: boolean;
  paymentConfigured: boolean;
  termsContent: string;
  privacyContent: string;
  refundContent: string;
}

export interface AuditLogRecord {
  id: string;
  action: string;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface TokenRecord {
  id: string;
  tokenHash: string;
  userId: string;
  purpose: 'PASSWORD_RESET' | 'EMAIL_VERIFY';
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  userAgent: string;
  ip: string;
}

export interface DatabaseSchema {
  users: UserRecord[];
  adminProfiles: AdminProfile[];
  sessions: SessionRecord[];
  tokens: TokenRecord[];
  classes: StoreClass[];
  subjects: StoreSubject[];
  products: ProductRecord[];
  coupons: CouponRecord[];
  couponRedemptions: CouponRedemptionRecord[];
  orders: OrderRecord[];
  paymentSubmissions: PaymentSubmissionRecord[];
  entitlements: EntitlementRecord[];
  downloadLogs: DownloadLogRecord[];
  settings: StoreSettings;
  auditLogs: AuditLogRecord[];
  carts?: Record<string, CartItemRecord[]>;
  meta: {
    version: number;
    seededAt: string | null;
    orderSequence: number;
  };
}
