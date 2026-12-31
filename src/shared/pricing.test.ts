import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpiUri,
  evaluateCouponForProduct,
  getEffectivePriceInr,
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
