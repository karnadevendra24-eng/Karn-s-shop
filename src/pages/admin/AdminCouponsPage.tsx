import React, { useCallback, useEffect, useState } from 'react';
import { AdminLayout } from '../../components/AdminLayout';
import { apiFetch, ApiError } from '../../lib/api';
import { formatDateTimeIn, formatInr } from '../../shared/pricing';
import type { CouponRecord, StoreClass } from '../../shared/types';

export function AdminCouponsPage() {
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [classes, setClasses] = useState<StoreClass[]>([]);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [discountValue, setDiscountValue] = useState('20');
  const [scope, setScope] = useState<'ALL' | 'CLASSES'>('ALL');
  const [selectedClassId, setSelectedClassId] = useState('class-9');
  const [minCart, setMinCart] = useState('');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [totalLimit, setTotalLimit] = useState('');
  const [perCustomerLimit, setPerCustomerLimit] = useState('1');
  const [expiresAt, setExpiresAt] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ coupons: CouponRecord[]; classes: StoreClass[] }>('/api/admin/coupons');
      setCoupons(res.coupons);
      setClasses(res.classes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load coupons.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code,
          description,
          discountType,
          discountValue: Number(discountValue),
          scope,
          eligibleClassIds: scope === 'CLASSES' ? [selectedClassId] : [],
          eligibleProductIds: [],
          minCartAmountInr: minCart ? Number(minCart) : null,
          maxDiscountInr: maxDiscount ? Number(maxDiscount) : null,
          totalUsageLimit: totalLimit ? Number(totalLimit) : null,
          perCustomerUsageLimit: perCustomerLimit ? Number(perCustomerLimit) : null,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
          active: true,
        }),
      });
      setCode('');
      setDescription('');
      setNotice('Coupon created.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create coupon.');
    }
  };

  const toggleActive = async (c: CouponRecord) => {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/coupons/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !c.active }),
      });
      setNotice(`Coupon ${c.code} ${!c.active ? 'activated' : 'deactivated'}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update coupon.');
    }
  };

  return (
    <AdminLayout
      title="Coupons"
      subtitle="All coupon codes are validated and applied transactionally on the server to prevent over-redemption."
    >
      {error && <div role="alert" className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">{notice}</div>}

      <div className="grid gap-8 lg:grid-cols-12">
        <form onSubmit={handleCreate} className="space-y-4 border border-[#27272A] bg-[#121214] p-6 lg:col-span-5">
          <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">Create Coupon</h2>
          <div>
            <label className="block text-xs text-[#A19E95]">Code *</label>
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="KB20"
              className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 font-mono text-sm uppercase text-[#F5F3EE]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A19E95]">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Launch discount"
              className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A19E95]">Type</label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'PERCENT' | 'FIXED')}
                className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              >
                <option value="PERCENT">Percent (%)</option>
                <option value="FIXED">Fixed (INR)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A19E95]">Value *</label>
              <input
                type="number"
                required
                min={1}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A19E95]">Eligibility</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as 'ALL' | 'CLASSES')}
                className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              >
                <option value="ALL">All Products</option>
                <option value="CLASSES">Selected Class</option>
              </select>
            </div>
            {scope === 'CLASSES' && (
              <div>
                <label className="block text-xs text-[#A19E95]">Class</label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A19E95]">Min Cart (INR)</label>
              <input
                type="number"
                min={0}
                value={minCart}
                onChange={(e) => setMinCart(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A19E95]">Max Discount (INR)</label>
              <input
                type="number"
                min={0}
                value={maxDiscount}
                onChange={(e) => setMaxDiscount(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A19E95]">Total Limit</label>
              <input
                type="number"
                min={1}
                value={totalLimit}
                onChange={(e) => setTotalLimit(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A19E95]">Per Customer</label>
              <input
                type="number"
                min={1}
                value={perCustomerLimit}
                onChange={(e) => setPerCustomerLimit(e.target.value)}
                className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#A19E95]">Expiry Date (optional)</label>
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] w-full bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
          >
            Create Coupon
          </button>
        </form>

        <section className="space-y-3 lg:col-span-7">
          {coupons.length === 0 ? (
            <div className="border border-[#27272A] bg-[#121214] p-10 text-center text-sm text-[#A19E95]">
              No coupons created yet.
            </div>
          ) : (
            coupons.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-4 border border-[#27272A] bg-[#121214] p-4">
                <div>
                  <p className="font-mono text-sm font-semibold text-[#E2C87B]">
                    {c.code}{' '}
                    <span className="font-sans text-xs font-normal text-[#A19E95]">
                      · {c.discountType === 'PERCENT' ? `${c.discountValue}% off` : `${formatInr(c.discountValue)} off`}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-[#A19E95]">
                    Used {c.usedCount}{c.totalUsageLimit ? ` / ${c.totalUsageLimit}` : ''}
                    {c.expiresAt ? ` · Expires ${formatDateTimeIn(c.expiresAt)}` : ''}
                    {' · '}
                    <span className={c.active ? 'text-emerald-400' : 'text-rose-400'}>
                      {c.active ? 'Active' : 'Inactive'}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleActive(c)}
                  className="text-xs font-medium text-[#D8D4C9] hover:text-[#E2C87B]"
                >
                  {c.active ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            ))
          )}
        </section>
      </div>
    </AdminLayout>
  );
}
