import type {
  AdminPermission,
  AdminProfile,
  BundleType,
  CartOverlap,
  CouponRecord,
  ProductRecord,
  ProductType,
  StoreSettings,
} from './types';

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100) / 100) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: Number.isInteger(safe) ? 0 : 2,
    minimumFractionDigits: Number.isInteger(safe) ? 0 : 2,
  }).format(safe);
}

export function getEffectivePriceInr(product: Pick<ProductRecord, 'priceInr' | 'salePriceInr'>): number {
  if (
    typeof product.salePriceInr === 'number' &&
    Number.isFinite(product.salePriceInr) &&
    product.salePriceInr >= 0 &&
    product.salePriceInr < product.priceInr
  ) {
    return roundCurrency(product.salePriceInr);
  }
  return roundCurrency(Math.max(0, product.priceInr));
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function normalizeCouponCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export interface CouponEvaluationInput {
  coupon: CouponRecord;
  product: Pick<ProductRecord, 'id' | 'classId' | 'priceInr' | 'salePriceInr'>;
  customerRedemptionCount: number;
  nowIso?: string;
}

export interface CouponEvaluationResult {
  valid: boolean;
  reason?: string;
  subtotalInr: number;
  discountInr: number;
  finalAmountInr: number;
}

export function normalizeProductType(
  product: Pick<ProductRecord, 'productType'> | null | undefined
): ProductType {
  return product?.productType === 'BUNDLE' ? 'BUNDLE' : 'EBOOK';
}

export function formatBundleTypeLabel(bundleType: BundleType | null | undefined): string {
  switch (bundleType) {
    case 'DUO':
      return 'DUO PACK';
    case 'TRIO':
      return 'TRIO PACK';
    case 'COMBO':
      return 'COMBO PACK';
    case 'COMPLETE_SET':
      return 'COMPLETE BOOK SET';
    case 'CUSTOM':
      return 'CUSTOM BUNDLE';
    default:
      return 'COMBO PACK';
  }
}

export function getProductEntitledIds(
  product: Pick<ProductRecord, 'id' | 'productType' | 'includedProductIds'>
): string[] {
  if (normalizeProductType(product) === 'BUNDLE') {
    const ids = Array.isArray(product.includedProductIds) ? product.includedProductIds : [];
    return Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  }
  return [product.id];
}

export interface BundlePricingSummary {
  combinedPriceInr: number;
  sellingPriceInr: number;
  savingsInr: number;
  discountPercent: number;
}

export function getBundlePricingSummary(
  bundlePriceInr: number,
  includedProducts: Array<Pick<ProductRecord, 'priceInr' | 'salePriceInr'>>
): BundlePricingSummary {
  const combinedPriceInr = roundCurrency(
    includedProducts.reduce((sum, item) => sum + getEffectivePriceInr(item), 0)
  );
  const sellingPriceInr = roundCurrency(Math.max(0, Number.isFinite(bundlePriceInr) ? bundlePriceInr : 0));
  const savingsInr = roundCurrency(Math.max(0, combinedPriceInr - sellingPriceInr));
  const discountPercent =
    combinedPriceInr > 0 ? Math.round((savingsInr / combinedPriceInr) * 100) : 0;
  return {
    combinedPriceInr,
    sellingPriceInr,
    savingsInr,
    discountPercent,
  };
}

export function detectCartOverlaps(
  items: Array<Pick<ProductRecord, 'id' | 'title' | 'productType' | 'includedProductIds'>>,
  titleById?: Map<string, string>
): CartOverlap[] {
  const overlaps: CartOverlap[] = [];
  const lookupTitle = (id: string) =>
    titleById?.get(id) || items.find((i) => i.id === id)?.title || id;

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      const typeA = normalizeProductType(a);
      const typeB = normalizeProductType(b);
      const entA = getProductEntitledIds(a);
      const entB = new Set(getProductEntitledIds(b));
      const shared = entA.filter((id) => entB.has(id));
      if (shared.length === 0) continue;

      const sharedTitles = shared.map(lookupTitle);
      if (typeA === 'BUNDLE' && typeB === 'EBOOK') {
        overlaps.push({
          type: 'BUNDLE_VS_INDIVIDUAL',
          sourceProductId: a.id,
          sourceTitle: a.title,
          sourceProductType: 'BUNDLE',
          conflictingProductId: b.id,
          conflictingTitle: b.title,
          conflictingProductType: 'EBOOK',
          overlappingBookIds: shared,
          overlappingBookTitles: sharedTitles,
          message: `"${b.title}" is already included in "${a.title}". Remove the duplicate before checkout to avoid paying twice.`,
        });
      } else if (typeA === 'EBOOK' && typeB === 'BUNDLE') {
        overlaps.push({
          type: 'BUNDLE_VS_INDIVIDUAL',
          sourceProductId: b.id,
          sourceTitle: b.title,
          sourceProductType: 'BUNDLE',
          conflictingProductId: a.id,
          conflictingTitle: a.title,
          conflictingProductType: 'EBOOK',
          overlappingBookIds: shared,
          overlappingBookTitles: sharedTitles,
          message: `"${a.title}" is already included in "${b.title}". Remove the duplicate before checkout to avoid paying twice.`,
        });
      } else if (typeA === 'BUNDLE' && typeB === 'BUNDLE') {
        overlaps.push({
          type: 'BUNDLE_VS_BUNDLE',
          sourceProductId: a.id,
          sourceTitle: a.title,
          sourceProductType: 'BUNDLE',
          conflictingProductId: b.id,
          conflictingTitle: b.title,
          conflictingProductType: 'BUNDLE',
          overlappingBookIds: shared,
          overlappingBookTitles: sharedTitles,
          message: `"${a.title}" and "${b.title}" both include: ${sharedTitles.join(', ')}. Resolve the overlap before checkout.`,
        });
      }
    }
  }

  return overlaps;
}

export interface CartCouponEvaluationInput {
  coupon: CouponRecord;
  items: Array<Pick<ProductRecord, 'id' | 'classId' | 'priceInr' | 'salePriceInr' | 'productType' | 'includedProductIds'>>;
  customerRedemptionCount: number;
  nowIso?: string;
}

export function evaluateCouponForCart(input: CartCouponEvaluationInput): CouponEvaluationResult {
  const { coupon, items, customerRedemptionCount } = input;
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const subtotalInr = roundCurrency(
    items.reduce((sum, item) => sum + getEffectivePriceInr(item), 0)
  );

  const reject = (reason: string): CouponEvaluationResult => ({
    valid: false,
    reason,
    subtotalInr,
    discountInr: 0,
    finalAmountInr: subtotalInr,
  });

  if (items.length === 0) {
    return reject('Your cart is empty.');
  }
  if (!coupon.active) {
    return reject('This coupon code is currently inactive.');
  }
  if (coupon.startAt && Date.parse(coupon.startAt) > nowMs) {
    return reject('This coupon code is not active yet.');
  }
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) < nowMs) {
    return reject('This coupon code has expired.');
  }
  if (
    typeof coupon.totalUsageLimit === 'number' &&
    coupon.totalUsageLimit >= 0 &&
    coupon.usedCount >= coupon.totalUsageLimit
  ) {
    return reject('This coupon has reached its total usage limit.');
  }
  if (
    typeof coupon.perCustomerUsageLimit === 'number' &&
    coupon.perCustomerUsageLimit >= 0 &&
    customerRedemptionCount >= coupon.perCustomerUsageLimit
  ) {
    return reject('You have already used this coupon the maximum number of times.');
  }
  if (
    typeof coupon.minCartAmountInr === 'number' &&
    subtotalInr < coupon.minCartAmountInr
  ) {
    return reject(`Minimum order amount of ${formatInr(coupon.minCartAmountInr)} is required for this coupon.`);
  }

  let eligibleSubtotalInr = subtotalInr;
  if (coupon.scope === 'CLASSES') {
    const matching = items.filter((item) => coupon.eligibleClassIds.includes(item.classId));
    if (matching.length === 0) {
      return reject('This coupon does not apply to the selected class.');
    }
    eligibleSubtotalInr = roundCurrency(
      matching.reduce((sum, item) => sum + getEffectivePriceInr(item), 0)
    );
  } else if (coupon.scope === 'PRODUCTS') {
    const matching = items.filter((item) => {
      if (coupon.eligibleProductIds.includes(item.id)) return true;
      return false;
    });
    if (matching.length === 0) {
      return reject('This coupon does not apply to the items in your cart.');
    }
    eligibleSubtotalInr = roundCurrency(
      matching.reduce((sum, item) => sum + getEffectivePriceInr(item), 0)
    );
  }

  let rawDiscount = 0;
  if (coupon.discountType === 'PERCENT') {
    const pct = Math.min(100, Math.max(0, coupon.discountValue));
    rawDiscount = (eligibleSubtotalInr * pct) / 100;
  } else {
    rawDiscount = Math.max(0, coupon.discountValue);
  }

  if (typeof coupon.maxDiscountInr === 'number' && coupon.maxDiscountInr >= 0) {
    rawDiscount = Math.min(rawDiscount, coupon.maxDiscountInr);
  }

  const boundedDiscount = roundCurrency(Math.min(eligibleSubtotalInr, Math.max(0, rawDiscount)));
  const finalAmountInr = roundCurrency(Math.max(0, subtotalInr - boundedDiscount));

  return {
    valid: true,
    subtotalInr,
    discountInr: boundedDiscount,
    finalAmountInr,
  };
}

export function evaluateCouponForProduct(input: CouponEvaluationInput): CouponEvaluationResult {
  return evaluateCouponForCart({
    coupon: input.coupon,
    items: [input.product],
    customerRedemptionCount: input.customerRedemptionCount,
    nowIso: input.nowIso,
  });
}

export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amountInr: number;
  orderRef: string;
  notePrefix?: string;
}): string | null {
  const upiId = params.upiId.trim();
  const payeeName = params.payeeName.trim();
  if (!upiId || !isValidUpiId(upiId)) {
    return null;
  }
  const amount = roundCurrency(Math.max(0, params.amountInr)).toFixed(2);
  const note = `${(params.notePrefix || 'KARN BROTHERS').trim()} ${params.orderRef}`.trim().slice(0, 80);
  const q = new URLSearchParams({
    pa: upiId,
    pn: payeeName || 'KARN BROTHERS',
    am: amount,
    cu: 'INR',
    tr: params.orderRef,
    tn: note,
  });
  return `upi://pay?${q.toString()}`;
}

export function isValidUpiId(upiId: string): boolean {
  const trimmed = upiId.trim();
  return /^[a-zA-Z0-9._\-]{2,64}@[a-zA-Z][a-zA-Z0-9]{1,32}$/.test(trimmed);
}

export function isValidUtr(utr: string): boolean {
  const cleaned = utr.trim().replace(/\s+/g, '');
  return /^[a-zA-Z0-9]{6,32}$/.test(cleaned);
}

export function isUpiPaymentConfigured(
  settings: Pick<StoreSettings, 'upiId' | 'payeeName' | 'upiQrImageUrl'> | null | undefined
): boolean {
  if (!settings) return false;
  const hasQr = typeof settings.upiQrImageUrl === 'string' && settings.upiQrImageUrl.trim().length > 0;
  const hasValidUpiId = typeof settings.upiId === 'string' && isValidUpiId(settings.upiId);
  const hasPayee = typeof settings.payeeName === 'string' && settings.payeeName.trim().length >= 2;
  return hasQr && hasValidUpiId && hasPayee;
}

export function hasAdminPermission(
  profile: Pick<AdminProfile, 'role' | 'permissions' | 'active'> | null | undefined,
  permission: AdminPermission
): boolean {
  if (!profile || !profile.active) return false;
  if (profile.role === 'MASTER_ADMIN') return true;
  return profile.permissions.includes(permission);
}

export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDateTimeIn(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatOrderStatusLabel(status: string): string {
  switch (status) {
    case 'AWAITING_PAYMENT':
      return 'Awaiting Payment';
    case 'PENDING_VERIFICATION':
      return 'PENDING APPROVAL';
    case 'PAID':
      return 'Approved & Paid';
    case 'REJECTED':
      return 'Rejected';
    case 'CANCELLED':
      return 'Cancelled';
    case 'REFUND_PENDING':
      return 'Refund Pending';
    case 'REFUNDED':
      return 'Refunded';
    default:
      return status;
  }
}

export function sanitizePublicUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/')) return trimmed;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
  return null;
}

export function extractPublicSettings(settings: StoreSettings) {
  return {
    storeName: settings.storeName,
    publisherName: settings.publisherName,
    tagline: settings.tagline,
    supportEmail: settings.supportEmail,
    supportPhone: settings.supportPhone,
    supportHours: settings.supportHours,
    announcementBanner: settings.announcementBanner,
    requireEmailVerification: settings.requireEmailVerification,
    upiId: settings.upiId,
    payeeName: settings.payeeName,
    upiQrImageUrl: settings.upiQrImageUrl,
    upiNotePrefix: settings.upiNotePrefix,
    upiDeepLinkEnabled: settings.upiDeepLinkEnabled,
    paymentConfigured: isUpiPaymentConfigured(settings),
    termsContent: settings.termsContent,
    privacyContent: settings.privacyContent,
    refundContent: settings.refundContent,
  };
}
