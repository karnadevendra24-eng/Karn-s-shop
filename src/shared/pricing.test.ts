import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpiUri,
  detectCartOverlaps,
  evaluateCouponForCart,
  evaluateCouponForProduct,
  getBundlePricingSummary,
  getEffectivePriceInr,
  getProductEntitledIds,
  hasAdminPermission,
  isUpiPaymentConfigured,
  isValidUpiId,
  isValidUtr,
  normalizeCouponCode,
} from './pricing';
import type { CouponRecord } from './types';

function makeCoupon(overrides: Partial<CouponRecord> = {}): CouponRecord {
  return {
    id: 'cpn-1',
    code: 'SAVE20',
    description: '20% off',
    discountType: 'PERCENT',
    discountValue: 20,
    scope: 'ALL',
    eligibleClassIds: [],
    eligibleProductIds: [],
    minCartAmountInr: null,
    maxDiscountInr: null,
    startAt: null,
    expiresAt: null,
    totalUsageLimit: null,
    perCustomerUsageLimit: null,
    usedCount: 0,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('getEffectivePriceInr uses sale price only when strictly lower', () => {
  assert.equal(getEffectivePriceInr({ priceInr: 69, salePriceInr: null }), 69);
  assert.equal(getEffectivePriceInr({ priceInr: 69, salePriceInr: 49 }), 49);
  assert.equal(getEffectivePriceInr({ priceInr: 69, salePriceInr: 99 }), 69);
});

test('normalizeCouponCode trims spaces and uppercases', () => {
  assert.equal(normalizeCouponCode('  kb 20 '), 'KB20');
});

test('evaluateCouponForProduct calculates percent discount with cap', () => {
  const result = evaluateCouponForProduct({
    coupon: makeCoupon({ discountType: 'PERCENT', discountValue: 50, maxDiscountInr: 20 }),
    product: { id: 'p1', classId: 'class-9', priceInr: 69, salePriceInr: null },
    customerRedemptionCount: 0,
    nowIso: '2026-06-01T00:00:00.000Z',
  });
  assert.equal(result.valid, true);
  assert.equal(result.discountInr, 20);
  assert.equal(result.finalAmountInr, 49);
});

test('evaluateCouponForProduct prevents negative totals for fixed discounts', () => {
  const result = evaluateCouponForProduct({
    coupon: makeCoupon({ discountType: 'FIXED', discountValue: 200 }),
    product: { id: 'p1', classId: 'class-9', priceInr: 29, salePriceInr: null },
    customerRedemptionCount: 0,
  });
  assert.equal(result.valid, true);
  assert.equal(result.discountInr, 29);
  assert.equal(result.finalAmountInr, 0);
});

test('evaluateCouponForProduct rejects expired, inactive, ineligible, and over-limit coupons', () => {
  const product = { id: 'p1', classId: 'class-9', priceInr: 69, salePriceInr: null };

  assert.equal(
    evaluateCouponForProduct({
      coupon: makeCoupon({ active: false }),
      product,
      customerRedemptionCount: 0,
    }).valid,
    false
  );

  assert.equal(
    evaluateCouponForProduct({
      coupon: makeCoupon({ expiresAt: '2025-01-01T00:00:00.000Z' }),
      product,
      customerRedemptionCount: 0,
      nowIso: '2026-01-01T00:00:00.000Z',
    }).valid,
    false
  );

  assert.equal(
    evaluateCouponForProduct({
      coupon: makeCoupon({ scope: 'CLASSES', eligibleClassIds: ['class-10'] }),
      product,
      customerRedemptionCount: 0,
    }).valid,
    false
  );

  assert.equal(
    evaluateCouponForProduct({
      coupon: makeCoupon({ totalUsageLimit: 5, usedCount: 5 }),
      product,
      customerRedemptionCount: 0,
    }).valid,
    false
  );

  assert.equal(
    evaluateCouponForProduct({
      coupon: makeCoupon({ perCustomerUsageLimit: 1 }),
      product,
      customerRedemptionCount: 1,
    }).valid,
    false
  );

  assert.equal(
    evaluateCouponForProduct({
      coupon: makeCoupon({ minCartAmountInr: 100 }),
      product,
      customerRedemptionCount: 0,
    }).valid,
    false
  );
});

test('UPI URI and UTR validation', () => {
  assert.equal(isValidUpiId('karnbrothers@okaxis'), true);
  assert.equal(isValidUpiId('not-a-upi'), false);

  const uri = buildUpiUri({
    upiId: 'karnbrothers@okaxis',
    payeeName: 'KARN BROTHERS PRIVATE LIMITED',
    amountInr: 69,
    orderRef: 'KB-2026-0001',
  });
  assert.ok(uri && uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('am=69.00'));
  assert.ok(uri.includes('cu=INR'));

  assert.equal(isValidUtr('412345678901'), true);
  assert.equal(isValidUtr('123'), false);
});

test('RBAC permission enforcement rejects inactive admins and enforces least privilege', () => {
  assert.equal(
    hasAdminPermission({ role: 'MASTER_ADMIN', permissions: [], active: true }, 'MANAGE_UPI_SETTINGS'),
    true
  );
  assert.equal(
    hasAdminPermission({ role: 'MASTER_ADMIN', permissions: [], active: false }, 'MANAGE_UPI_SETTINGS'),
    false
  );
  assert.equal(
    hasAdminPermission({ role: 'ORDER_ADMIN', permissions: ['VERIFY_PAYMENTS'], active: true }, 'VERIFY_PAYMENTS'),
    true
  );
  assert.equal(
    hasAdminPermission({ role: 'ORDER_ADMIN', permissions: ['VERIFY_PAYMENTS'], active: true }, 'MANAGE_UPI_SETTINGS'),
    false
  );
  assert.equal(
    hasAdminPermission({ role: 'SUPPORT_ADMIN', permissions: ['VIEW_ORDERS'], active: true }, 'MANAGE_ADMINS'),
    false
  );
});

test('isUpiPaymentConfigured requires uploaded QR, valid UPI ID, and payee name', () => {
  assert.equal(isUpiPaymentConfigured(null), false);
  assert.equal(
    isUpiPaymentConfigured({ upiId: '', payeeName: '', upiQrImageUrl: null }),
    false
  );
  assert.equal(
    isUpiPaymentConfigured({ upiId: 'owner@ybl', payeeName: 'Store Owner', upiQrImageUrl: null }),
    false
  );
  assert.equal(
    isUpiPaymentConfigured({ upiId: 'invalid-upi', payeeName: 'Store Owner', upiQrImageUrl: '/media/qr.png' }),
    false
  );
  assert.equal(
    isUpiPaymentConfigured({ upiId: 'owner@ybl', payeeName: '', upiQrImageUrl: '/media/qr.png' }),
    false
  );
  assert.equal(
    isUpiPaymentConfigured({ upiId: 'owner@ybl', payeeName: 'Store Owner', upiQrImageUrl: '/media/qr.png' }),
    true
  );
});

test('getBundlePricingSummary calculates combined price, savings, and discount percentage', () => {
  const duo = getBundlePricingSummary(109, [
    { priceInr: 69, salePriceInr: null },
    { priceInr: 69, salePriceInr: null },
  ]);
  assert.equal(duo.combinedPriceInr, 138);
  assert.equal(duo.sellingPriceInr, 109);
  assert.equal(duo.savingsInr, 29);
  assert.equal(duo.discountPercent, 21);

  const saleIncluded = getBundlePricingSummary(99, [
    { priceInr: 69, salePriceInr: 59 },
    { priceInr: 69, salePriceInr: null },
  ]);
  assert.equal(saleIncluded.combinedPriceInr, 128);
  assert.equal(saleIncluded.savingsInr, 29);

  const higherBundle = getBundlePricingSummary(200, [
    { priceInr: 69, salePriceInr: null },
    { priceInr: 69, salePriceInr: null },
  ]);
  assert.equal(higherBundle.savingsInr, 0);
  assert.equal(higherBundle.discountPercent, 0);
});

test('getProductEntitledIds returns deduplicated individual eBook IDs for ebooks and bundles', () => {
  assert.deepEqual(
    getProductEntitledIds({ id: 'math', productType: 'EBOOK', includedProductIds: [] }),
    ['math']
  );
  assert.deepEqual(
    getProductEntitledIds({
      id: 'duo-1',
      productType: 'BUNDLE',
      includedProductIds: ['math', 'sci', 'math'],
    }),
    ['math', 'sci']
  );
});

test('detectCartOverlaps detects bundle vs individual and bundle vs bundle conflicts', () => {
  const titles = new Map([
    ['math', 'Mathematics'],
    ['sci', 'Science'],
    ['hacks', 'Exam Hacks'],
    ['duo-ms', 'Math + Science Duo Pack'],
    ['trio-msh', 'Complete Trio Pack'],
  ]);

  const noOverlap = detectCartOverlaps(
    [
      { id: 'math', title: 'Mathematics', productType: 'EBOOK' },
      { id: 'sci', title: 'Science', productType: 'EBOOK' },
      { id: 'hacks', title: 'Exam Hacks', productType: 'EBOOK' },
    ],
    titles
  );
  assert.equal(noOverlap.length, 0);

  const bundleVsIndiv = detectCartOverlaps(
    [
      { id: 'duo-ms', title: 'Math + Science Duo Pack', productType: 'BUNDLE', includedProductIds: ['math', 'sci'] },
      { id: 'math', title: 'Mathematics', productType: 'EBOOK' },
      { id: 'hacks', title: 'Exam Hacks', productType: 'EBOOK' },
    ],
    titles
  );
  assert.equal(bundleVsIndiv.length, 1);
  assert.equal(bundleVsIndiv[0].type, 'BUNDLE_VS_INDIVIDUAL');
  assert.equal(bundleVsIndiv[0].sourceProductId, 'duo-ms');
  assert.equal(bundleVsIndiv[0].conflictingProductId, 'math');
  assert.deepEqual(bundleVsIndiv[0].overlappingBookIds, ['math']);

  const bundleVsBundle = detectCartOverlaps(
    [
      { id: 'duo-ms', title: 'Math + Science Duo Pack', productType: 'BUNDLE', includedProductIds: ['math', 'sci'] },
      { id: 'trio-msh', title: 'Complete Trio Pack', productType: 'BUNDLE', includedProductIds: ['math', 'sci', 'hacks'] },
    ],
    titles
  );
  assert.equal(bundleVsBundle.length, 1);
  assert.equal(bundleVsBundle[0].type, 'BUNDLE_VS_BUNDLE');
  assert.deepEqual(bundleVsBundle[0].overlappingBookIds, ['math', 'sci']);
});

test('evaluateCouponForCart handles multi-product subtotal, class scope, and caps', () => {
  const items = [
    { id: 'math', classId: 'class-9', priceInr: 69, salePriceInr: null },
    { id: 'sci', classId: 'class-9', priceInr: 69, salePriceInr: null },
    { id: 'hacks', classId: 'class-10', priceInr: 29, salePriceInr: null },
  ];

  // Full cart subtotal = 167
  const allScope = evaluateCouponForCart({
    coupon: makeCoupon({ discountType: 'FIXED', discountValue: 20, minCartAmountInr: 150 }),
    items,
    customerRedemptionCount: 0,
  });
  assert.equal(allScope.valid, true);
  assert.equal(allScope.subtotalInr, 167);
  assert.equal(allScope.discountInr, 20);
  assert.equal(allScope.finalAmountInr, 147);

  // Class-scoped percent discount only applies to eligible class-9 subtotal (138)
  const classScope = evaluateCouponForCart({
    coupon: makeCoupon({ discountType: 'PERCENT', discountValue: 10, scope: 'CLASSES', eligibleClassIds: ['class-9'] }),
    items,
    customerRedemptionCount: 0,
  });
  assert.equal(classScope.valid, true);
  assert.equal(classScope.subtotalInr, 167);
  assert.equal(classScope.discountInr, 13.8);
  assert.equal(classScope.finalAmountInr, 153.2);

  // Empty cart rejected
  const emptyRes = evaluateCouponForCart({
    coupon: makeCoupon(),
    items: [],
    customerRedemptionCount: 0,
  });
  assert.equal(emptyRes.valid, false);
});

