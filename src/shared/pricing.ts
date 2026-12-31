import type {
  AdminPermission,
  AdminProfile,
  CouponRecord,
  ProductRecord,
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

export function evaluateCouponForProduct(input: CouponEvaluationInput): CouponEvaluationResult {
  const { coupon, product, customerRedemptionCount } = input;
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const subtotalInr = getEffectivePriceInr(product);

  const reject = (reason: string): CouponEvaluationResult => ({
    valid: false,
    reason,
    subtotalInr,
    discountInr: 0,
    finalAmountInr: subtotalInr,
  });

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
  if (coupon.scope === 'CLASSES' && !coupon.eligibleClassIds.includes(product.classId)) {
    return reject('This coupon does not apply to the selected class.');
  }
  if (coupon.scope === 'PRODUCTS' && !coupon.eligibleProductIds.includes(product.id)) {
    return reject('This coupon does not apply to this eBook.');
  }

  let rawDiscount = 0;
  if (coupon.discountType === 'PERCENT') {
    const pct = Math.min(100, Math.max(0, coupon.discountValue));
    rawDiscount = (subtotalInr * pct) / 100;
  } else {
    rawDiscount = Math.max(0, coupon.discountValue);
  }

  if (typeof coupon.maxDiscountInr === 'number' && coupon.maxDiscountInr >= 0) {
    rawDiscount = Math.min(rawDiscount, coupon.maxDiscountInr);
  }

  // Round discount to whole rupee or 2 decimals cleanly, never exceeding subtotal
  const boundedDiscount = roundCurrency(Math.min(subtotalInr, Math.max(0, rawDiscount)));
  const finalAmountInr = roundCurrency(Math.max(0, subtotalInr - boundedDiscount));

  return {
    valid: true,
    subtotalInr,
    discountInr: boundedDiscount,
    finalAmountInr,
  };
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
