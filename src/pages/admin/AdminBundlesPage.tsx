import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  Package,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AdminLayout } from '../../components/AdminLayout';
import { BookCover } from '../../components/BookCover';
import { ConfirmModal } from '../../components/ConfirmModal';
import { OrderStatusText } from '../../components/StatusLabel';
import { apiFetch, ApiError } from '../../lib/api';
import {
  formatBundleTypeLabel,
  formatInr,
  getBundlePricingSummary,
} from '../../shared/pricing';
import type {
  BundleType,
  ProductStatus,
  PublicProduct,
  StoreClass,
} from '../../shared/types';

interface AdminBundleRow extends PublicProduct {
  ordersCount: number;
  paidOrdersCount: number;
  pendingOrdersCount: number;
  revenueInr: number;
  canDelete: boolean;
}

interface BundleSummary {
  totalBundles: number;
  publishedBundles: number;
  totalBundleOrders: number;
  totalBundleRevenueInr: number;
}

const BUNDLE_TYPES: Array<{ value: BundleType; label: string; hint: string }> = [
  { value: 'DUO', label: 'Duo Pack', hint: 'Exactly 2 eBooks' },
  { value: 'TRIO', label: 'Trio Pack', hint: 'Exactly 3 eBooks' },
  { value: 'COMBO', label: 'Combo Pack', hint: '2 or more eBooks' },
  { value: 'COMPLETE_SET', label: 'Complete Book Set', hint: 'Full set of eBooks' },
  { value: 'CUSTOM', label: 'Custom Bundle', hint: 'Any 2+ eBooks' },
];

const MAX_COVER_BYTES = 10 * 1024 * 1024;

function validateCoverFile(file: File): string | null {
  const allowedExt = /\.(png|jpe?g|webp)$/i.test(file.name);
  const allowedTypes = new Set([
    'image/png',
    'image/x-png',
    'image/jpeg',
    'image/jpg',
    'image/pjpeg',
    'image/webp',
    '',
  ]);
  if (!allowedExt && !allowedTypes.has((file.type || '').toLowerCase())) {
    return 'Cover image must be a PNG, JPG, JPEG, or WebP file.';
  }
  if (file.size > MAX_COVER_BYTES) {
    return 'Cover image must be 10 MB or smaller.';
  }
  return null;
}

interface BundleFormState {
  id: string | null;
  title: string;
  subtitle: string;
  bundleType: BundleType;
  classId: string;
  includedProductIds: string[];
  priceInr: string;
  description: string;
  status: ProductStatus;
  coverImageUrl: string;
}

function emptyForm(defaultClassId: string): BundleFormState {
  return {
    id: null,
    title: '',
    subtitle: '',
    bundleType: 'DUO',
    classId: defaultClassId,
    includedProductIds: [],
    priceInr: '',
    description: '',
    status: 'PUBLISHED',
    coverImageUrl: '',
  };
}

export function AdminBundlesPage() {
  const [bundles, setBundles] = useState<AdminBundleRow[]>([]);
  const [ebooks, setEbooks] = useState<PublicProduct[]>([]);
  const [classes, setClasses] = useState<StoreClass[]>([]);
  const [summary, setSummary] = useState<BundleSummary>({
    totalBundles: 0,
    publishedBundles: 0,
    totalBundleOrders: 0,
    totalBundleRevenueInr: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<BundleFormState>(() => emptyForm('class-9'));
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const createdBundleIdRef = useRef<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<AdminBundleRow | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        bundles: AdminBundleRow[];
        ebooks: PublicProduct[];
        classes: StoreClass[];
        summary: BundleSummary;
      }>('/api/admin/bundles');
      setBundles(res.bundles);
      setEbooks(res.ebooks);
      setClasses(res.classes);
      setSummary(res.summary);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load bundles.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [coverFile]);

  const openCreateModal = () => {
    setForm(emptyForm(classes[0]?.id || 'class-9'));
    setCoverFile(null);
    setFormError('');
    createdBundleIdRef.current = null;
    setModalOpen(true);
  };

  const openEditModal = (bundle: AdminBundleRow) => {
    setForm({
      id: bundle.id,
      title: bundle.title,
      subtitle: bundle.subtitle || '',
      bundleType: bundle.bundleType || 'COMBO',
      classId: bundle.classId,
      includedProductIds: [...(bundle.includedProductIds || [])],
      priceInr: String(bundle.priceInr),
      description: bundle.description || '',
      status: bundle.status,
      coverImageUrl: bundle.coverImageUrl || '',
    });
    setCoverFile(null);
    setFormError('');
    createdBundleIdRef.current = bundle.id;
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setCoverFile(null);
    setFormError('');
    createdBundleIdRef.current = null;
  };

  const toggleIncludedBook = (bookId: string) => {
    setForm((prev) => {
      const exists = prev.includedProductIds.includes(bookId);
      const next = exists
        ? prev.includedProductIds.filter((id) => id !== bookId)
        : [...prev.includedProductIds, bookId];
      return { ...prev, includedProductIds: next };
    });
  };

  const selectedBooks = useMemo(() => {
    const map = new Map(ebooks.map((b) => [b.id, b]));
    return form.includedProductIds
      .map((id) => map.get(id))
      .filter((b): b is PublicProduct => Boolean(b));
  }, [ebooks, form.includedProductIds]);

  const parsedSellingPrice = form.priceInr.trim() === '' ? 0 : Number(form.priceInr);
  const pricingSummary = useMemo(
    () =>
      getBundlePricingSummary(
        Number.isFinite(parsedSellingPrice) && parsedSellingPrice >= 0 ? parsedSellingPrice : 0,
        selectedBooks
      ),
    [parsedSellingPrice, selectedBooks]
  );

  const availableExistingCovers = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ title: string; url: string }> = [];
    for (const b of ebooks) {
      if (b.coverImageUrl && !seen.has(b.coverImageUrl)) {
        seen.add(b.coverImageUrl);
        list.push({ title: b.title, url: b.coverImageUrl });
      }
    }
    return list;
  }, [ebooks]);

  const previewCoverSrc = coverPreviewUrl || form.coverImageUrl || '';
  const selectedClassName =
    classes.find((c) => c.id === form.classId)?.name || 'Class';

  const handleCoverPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    e.target.value = '';
    if (!f) return;
    const err = validateCoverFile(f);
    if (err) {
      setFormError(err);
      return;
    }
    setFormError('');
    setCoverFile(f);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const title = form.title.trim();
    if (!title) {
      setFormError('Please enter a bundle name.');
      return;
    }
    if (form.includedProductIds.length < 2) {
      setFormError('Select at least 2 individual eBooks to include in this bundle.');
      return;
    }
    if (form.bundleType === 'DUO' && form.includedProductIds.length !== 2) {
      setFormError('A Duo Pack must include exactly 2 individual eBooks.');
      return;
    }
    if (form.bundleType === 'TRIO' && form.includedProductIds.length !== 3) {
      setFormError('A Trio Pack must include exactly 3 individual eBooks.');
      return;
    }
    const price = Number(form.priceInr);
    if (form.priceInr.trim() === '' || !Number.isFinite(price) || price < 0) {
      setFormError('Please enter a valid bundle selling price.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title,
        subtitle: form.subtitle.trim(),
        bundleType: form.bundleType,
        classId: form.classId,
        includedProductIds: form.includedProductIds,
        priceInr: price,
        description: form.description.trim(),
        status: form.status,
        // If uploading a new file, keep existing coverImageUrl until upload replaces it
        coverImageUrl: coverFile ? form.coverImageUrl : form.coverImageUrl,
      };

      let targetId = form.id || createdBundleIdRef.current;
      if (!targetId) {
        const created = await apiFetch<{ bundle: PublicProduct }>('/api/admin/bundles', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        targetId = created.bundle.id;
        createdBundleIdRef.current = targetId;
      } else {
        await apiFetch(`/api/admin/bundles/${targetId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }

      if (coverFile && targetId) {
        const fd = new FormData();
        fd.append('cover', coverFile);
        await apiFetch(`/api/admin/products/${targetId}/cover`, {
          method: 'POST',
          body: fd,
        });
      }

      setNotice(
        form.id ? `Updated bundle "${title}".` : `Created bundle "${title}".`
      );
      closeModal();
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to save bundle.');
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (b: AdminBundleRow) => {
    setError('');
    setNotice('');
    const nextStatus: ProductStatus = b.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED';
    setBusyId(b.id);
    try {
      await apiFetch(`/api/admin/bundles/${b.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`"${b.title}" is now ${nextStatus}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Status update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/bundles/${deleteTarget.id}`, { method: 'DELETE' });
      setNotice(
        `Deleted bundle "${deleteTarget.title}". Original individual eBooks remain intact.`
      );
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete bundle.');
      setDeleteTarget(null);
    }
  };

  return (
    <AdminLayout
      title="Combos & Bundles"
      subtitle="Combine existing individual eBooks into discounted Duo, Trio, or Custom packs without altering the original books."
      action={
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Create Combo / Bundle</span>
        </button>
      }
    >
      {error && (
        <div role="alert" className="mb-4 border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 border border-emerald-500/40 bg-emerald-950/20 p-3 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {/* Bundle Summary KPIs */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border border-[#27272A] bg-[#121214] p-5">
          <p className="text-xs text-[#A19E95]">Total Bundles</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#F5F3EE]">
            {summary.totalBundles}
          </p>
          <p className="mt-1 text-xs text-[#A19E95]">All created combo packs</p>
        </div>
        <div className="border border-[#27272A] bg-[#121214] p-5">
          <p className="text-xs text-[#A19E95]">Published Bundles</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#E2C87B]">
            {summary.publishedBundles}
          </p>
          <p className="mt-1 text-xs text-[#A19E95]">Live on customer store</p>
        </div>
        <div className="border border-[#27272A] bg-[#121214] p-5">
          <p className="text-xs text-[#A19E95]">Bundle Orders</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#F5F3EE]">
            {summary.totalBundleOrders}
          </p>
          <p className="mt-1 text-xs text-[#A19E95]">Orders containing bundles</p>
        </div>
        <div className="border border-[#27272A] bg-[#121214] p-5">
          <p className="text-xs text-[#A19E95]">Confirmed Bundle Revenue</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-emerald-400">
            {formatInr(summary.totalBundleRevenueInr)}
          </p>
          <p className="mt-1 text-xs text-[#A19E95]">From verified PAID orders</p>
        </div>
      </div>

      {loading ? (
        <div className="h-56 animate-pulse bg-[#121214]" />
      ) : bundles.length === 0 ? (
        <div className="border border-[#27272A] bg-[#121214] p-12 text-center">
          <Package className="mx-auto h-8 w-8 text-[#C9A44C]" aria-hidden="true" />
          <p className="mt-3 font-display text-xl text-[#F5F3EE]">No bundles created yet</p>
          <p className="mt-1.5 text-xs text-[#A19E95]">
            Click “Create Combo / Bundle” to group two or more individual eBooks at a discounted price.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-5 inline-flex min-h-[40px] items-center gap-2 bg-[#C9A44C] px-5 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create First Bundle</span>
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#27272A]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#27272A] bg-[#121214] text-xs font-medium text-[#A19E95]">
              <tr>
                <th className="px-4 py-3.5">Cover</th>
                <th className="px-4 py-3.5">Bundle &amp; Included eBooks</th>
                <th className="px-4 py-3.5">Class</th>
                <th className="px-4 py-3.5">Pricing</th>
                <th className="px-4 py-3.5">Sales</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {bundles.map((b) => {
                const combined = b.combinedIndividualPriceInr ?? b.priceInr;
                const savings = b.savingsInr ?? 0;
                const discountPct = b.discountPercent ?? 0;
                return (
                  <tr key={b.id} className="hover:bg-[#121214]/50">
                    <td className="px-4 py-3">
                      <div className="h-16 w-12 shrink-0 overflow-hidden border border-[#27272A] bg-[#0A0A0B]">
                        {b.coverImageUrl ? (
                          <img
                            src={b.coverImageUrl}
                            alt={b.title}
                            className="h-full w-full object-cover object-center"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[10px] text-[#6B6861]">
                            <Package className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <p className="text-[11px] font-semibold tracking-[0.1em] text-[#E2C87B] uppercase">
                        {formatBundleTypeLabel(b.bundleType)}
                      </p>
                      <p className="mt-0.5 font-medium text-[#F5F3EE]">{b.title}</p>
                      <p className="mt-1 text-xs text-[#A19E95]">
                        Includes ({b.includedProductIds.length}):{' '}
                        {(b.includedProducts || []).map((i) => i.title).join(' · ') || '—'}
                      </p>
                    </td>
                    <td className="px-4 py-4 text-xs text-[#D8D4C9] whitespace-nowrap">
                      {classes.find((c) => c.id === b.classId)?.name || b.classId}
                    </td>
                    <td className="px-4 py-4 text-xs tabular-nums whitespace-nowrap">
                      <p className="font-semibold text-[#F5F3EE]">{formatInr(b.priceInr)}</p>
                      {combined > b.priceInr && (
                        <p className="text-[#6B6861] line-through">{formatInr(combined)}</p>
                      )}
                      {savings > 0 && (
                        <p className="text-emerald-400">
                          Save {formatInr(savings)} ({discountPct}%)
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-4 text-xs tabular-nums whitespace-nowrap">
                      <p className="text-[#F5F3EE]">{b.ordersCount} order(s)</p>
                      <p className="text-emerald-400">{formatInr(b.revenueInr)} rev.</p>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <OrderStatusText status={b.status} />
                    </td>
                    <td className="px-4 py-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          disabled={busyId === b.id}
                          onClick={() => openEditModal(b)}
                          className="inline-flex items-center gap-1 text-[#E2C87B] hover:underline disabled:opacity-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === b.id}
                          onClick={() => void togglePublish(b)}
                          className="text-[#D8D4C9] hover:text-[#F5F3EE] disabled:opacity-50"
                        >
                          {b.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                        </button>
                        {b.canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(b)}
                            aria-label={`Delete ${b.title}`}
                            className="text-rose-400 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Combo & Bundle Modal with Live Preview */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-4 sm:py-8"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bundle-modal-title"
        >
          <div className="w-full max-w-5xl border border-[#27272A] bg-[#121214]">
            <div className="flex items-center justify-between border-b border-[#27272A] px-6 py-4">
              <div>
                <h2 id="bundle-modal-title" className="font-display text-2xl font-semibold text-[#F5F3EE]">
                  {form.id ? 'Edit Combo / Bundle' : 'Create Combo / Bundle'}
                </h2>
                <p className="mt-0.5 text-xs text-[#A19E95]">
                  Changes apply only to this bundle. Original individual eBooks remain unchanged.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="flex h-9 w-9 items-center justify-center border border-[#27272A] text-[#A19E95] hover:text-[#F5F3EE]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="grid gap-6 p-6 lg:grid-cols-12">
              <div className="space-y-5 lg:col-span-8">
                {formError && (
                  <div role="alert" className="border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">
                    {formError}
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="bundle-title" className="block text-xs text-[#D8D4C9]">
                      Bundle Name *
                    </label>
                    <input
                      id="bundle-title"
                      required
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      placeholder="e.g., Class 10 Maths + Science Duo Pack"
                      className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE]"
                    />
                  </div>

                  <div>
                    <label htmlFor="bundle-type" className="block text-xs text-[#D8D4C9]">
                      Bundle Type *
                    </label>
                    <select
                      id="bundle-type"
                      value={form.bundleType}
                      onChange={(e) =>
                        setForm({ ...form, bundleType: e.target.value as BundleType })
                      }
                      className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                    >
                      {BUNDLE_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label} ({t.hint})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="bundle-class" className="block text-xs text-[#D8D4C9]">
                      Class *
                    </label>
                    <select
                      id="bundle-class"
                      value={form.classId}
                      onChange={(e) => setForm({ ...form, classId: e.target.value })}
                      className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="bundle-subtitle" className="block text-xs text-[#D8D4C9]">
                      Subtitle (optional)
                    </label>
                    <input
                      id="bundle-subtitle"
                      value={form.subtitle}
                      onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                      placeholder="Short value line shown below cover"
                      className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE]"
                    />
                  </div>
                </div>

                {/* Select Existing Individual eBooks */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#D8D4C9]">
                      Select Individual eBooks ({form.includedProductIds.length} selected) *
                    </span>
                    <span className="text-[11px] text-[#E2C87B]">
                      {BUNDLE_TYPES.find((t) => t.value === form.bundleType)?.hint}
                    </span>
                  </div>
                  {ebooks.length < 2 ? (
                    <p className="mt-2 border border-amber-500/40 bg-amber-950/20 p-3 text-xs text-amber-300">
                      Publish or create at least 2 individual eBooks first to build a bundle.
                    </p>
                  ) : (
                    <div className="mt-2 grid max-h-60 gap-2 overflow-y-auto border border-[#27272A] bg-[#0A0A0B] p-3 sm:grid-cols-2">
                      {ebooks.map((book) => {
                        const checked = form.includedProductIds.includes(book.id);
                        const clsName =
                          classes.find((c) => c.id === book.classId)?.name || 'Class';
                        return (
                          <button
                            key={book.id}
                            type="button"
                            onClick={() => toggleIncludedBook(book.id)}
                            className={`flex items-center gap-3 border p-2.5 text-left transition-colors ${
                              checked
                                ? 'border-[#C9A44C] bg-[#C9A44C]/10'
                                : 'border-[#27272A] bg-[#121214] hover:border-[#3F3F46]'
                            }`}
                          >
                            <div
                              className={`flex h-5 w-5 shrink-0 items-center justify-center border ${
                                checked
                                  ? 'border-[#C9A44C] bg-[#C9A44C] text-[#0A0A0B]'
                                  : 'border-[#3F3F46] bg-transparent'
                              }`}
                            >
                              {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium text-[#F5F3EE]">
                                {book.title}
                              </p>
                              <p className="text-[11px] text-[#A19E95] tabular-nums">
                                {clsName} · {formatInr(book.effectivePriceInr)}
                                {book.status !== 'PUBLISHED' ? ` · ${book.status}` : ''}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Bundle Pricing Auto Calculator */}
                <div className="grid gap-4 border border-[#27272A] bg-[#0A0A0B] p-4 sm:grid-cols-4">
                  <div>
                    <p className="text-[11px] text-[#A19E95]">Combined Price</p>
                    <p className="mt-1 font-display text-xl font-semibold tabular-nums text-[#F5F3EE]">
                      {formatInr(pricingSummary.combinedPriceInr)}
                    </p>
                  </div>
                  <div>
                    <label htmlFor="bundle-price" className="block text-[11px] text-[#E2C87B]">
                      Bundle Price (INR) *
                    </label>
                    <input
                      id="bundle-price"
                      type="number"
                      min={0}
                      required
                      value={form.priceInr}
                      onChange={(e) => setForm({ ...form, priceInr: e.target.value })}
                      placeholder="e.g., 109"
                      className="mt-1 min-h-[38px] w-full border border-[#C9A44C]/60 bg-[#121214] px-3 text-sm font-semibold tabular-nums text-[#F5F3EE]"
                    />
                  </div>
                  <div>
                    <p className="text-[11px] text-[#A19E95]">Customer Savings</p>
                    <p className="mt-1 font-display text-xl font-semibold tabular-nums text-emerald-400">
                      {formatInr(pricingSummary.savingsInr)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#A19E95]">Discount %</p>
                    <p className="mt-1 font-display text-xl font-semibold tabular-nums text-emerald-400">
                      {pricingSummary.discountPercent}%
                    </p>
                  </div>
                </div>

                {/* Description & Status */}
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="bundle-desc" className="block text-xs text-[#D8D4C9]">
                      Description
                    </label>
                    <textarea
                      id="bundle-desc"
                      rows={3}
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      placeholder="Explain why students save by buying this bundle together."
                      className="mt-1 w-full border border-[#27272A] bg-[#0A0A0B] p-3 text-sm text-[#F5F3EE]"
                    />
                  </div>
                  <div>
                    <label htmlFor="bundle-status" className="block text-xs text-[#D8D4C9]">
                      Status
                    </label>
                    <select
                      id="bundle-status"
                      value={form.status}
                      onChange={(e) =>
                        setForm({ ...form, status: e.target.value as ProductStatus })
                      }
                      className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                    >
                      <option value="PUBLISHED">Published (Live)</option>
                      <option value="DRAFT">Draft (Hidden)</option>
                      <option value="ARCHIVED">Archived</option>
                    </select>
                  </div>
                </div>

                {/* Cover Upload or Reuse Existing Individual eBook Cover */}
                <div className="space-y-3 border-t border-[#27272A] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#D8D4C9]">
                      Bundle Cover Image
                    </span>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 border border-[#C9A44C]/60 px-3 text-xs font-medium text-[#E2C87B] hover:border-[#C9A44C]">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{coverFile ? 'Change Uploaded Cover' : 'Upload New Cover'}</span>
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={handleCoverPick}
                        />
                      </label>
                      {(coverFile || form.coverImageUrl) && (
                        <button
                          type="button"
                          onClick={() => {
                            setCoverFile(null);
                            setForm({ ...form, coverImageUrl: '' });
                          }}
                          className="text-xs text-rose-400 hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  {coverFile && (
                    <p className="text-[11px] text-emerald-400">
                      New cover selected: {coverFile.name} (will upload on save)
                    </p>
                  )}

                  {availableExistingCovers.length > 0 && (
                    <div>
                      <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] text-[#A19E95]">
                        <ImageIcon className="h-3 w-3" aria-hidden="true" />
                        <span>Or reuse an existing individual eBook cover:</span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {availableExistingCovers.map((c) => {
                          const active = !coverFile && form.coverImageUrl === c.url;
                          return (
                            <button
                              key={c.url}
                              type="button"
                              onClick={() => {
                                setCoverFile(null);
                                setForm({ ...form, coverImageUrl: c.url });
                              }}
                              title={c.title}
                              className={`h-16 w-12 overflow-hidden border-2 transition-colors ${
                                active
                                  ? 'border-[#C9A44C]'
                                  : 'border-[#27272A] hover:border-[#6B6861]'
                              }`}
                            >
                              <img
                                src={c.url}
                                alt={c.title}
                                className="h-full w-full object-cover object-center"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-3 border-t border-[#27272A] pt-4">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[42px] border border-[#27272A] px-5 text-xs text-[#F5F3EE]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[42px] bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863] disabled:opacity-60"
                  >
                    {saving ? 'Saving…' : form.id ? 'Save Bundle Changes' : 'Create Bundle'}
                  </button>
                </div>
              </div>

              {/* Live Storefront Preview */}
              <aside className="flex flex-col border border-[#27272A] bg-[#0A0A0B] p-5 lg:col-span-4">
                <p className="text-[11px] font-semibold tracking-[0.14em] text-[#E2C87B] uppercase">
                  Live Storefront Preview
                </p>
                <div className="mx-auto mt-4 w-48">
                  <BookCover
                    title={form.title || 'Your Bundle Name'}
                    subtitle={form.subtitle || `${selectedBooks.length} eBooks`}
                    category={formatBundleTypeLabel(form.bundleType)}
                    classNameLabel={selectedClassName.toUpperCase()}
                    imageUrl={previewCoverSrc}
                  />
                </div>
                <div className="mt-4 text-center">
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-[#E2C87B] uppercase">
                    {formatBundleTypeLabel(form.bundleType)} · {selectedBooks.length} eBooks
                  </p>
                  <p className="mt-1 text-sm font-medium text-[#F5F3EE]">
                    {form.title || 'Untitled Bundle'}
                  </p>
                  <div className="mt-2 flex items-baseline justify-center gap-2 tabular-nums">
                    <span className="text-lg font-semibold text-emerald-400">
                      {formatInr(
                        Number.isFinite(parsedSellingPrice) && parsedSellingPrice >= 0
                          ? parsedSellingPrice
                          : 0
                      )}
                    </span>
                    {pricingSummary.combinedPriceInr > parsedSellingPrice && (
                      <span className="text-xs text-[#6B6861] line-through">
                        {formatInr(pricingSummary.combinedPriceInr)}
                      </span>
                    )}
                  </div>
                  {pricingSummary.savingsInr > 0 && (
                    <p className="mt-1 text-xs font-medium text-emerald-400">
                      Save {formatInr(pricingSummary.savingsInr)} ({pricingSummary.discountPercent}% OFF)
                    </p>
                  )}
                </div>

                <div className="mt-5 border-t border-[#27272A] pt-4 text-xs">
                  <p className="font-medium text-[#D8D4C9]">Included eBooks:</p>
                  {selectedBooks.length === 0 ? (
                    <p className="mt-1.5 text-[#6B6861]">Select individual eBooks from the list.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {selectedBooks.map((b) => (
                        <li
                          key={b.id}
                          className="flex items-center justify-between gap-2 text-[#A19E95]"
                        >
                          <span className="truncate">{b.title}</span>
                          <span className="shrink-0 tabular-nums">
                            {formatInr(b.effectivePriceInr)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </aside>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete this bundle?"
        message={`"${deleteTarget?.title}" will be removed from the store. All original individual eBooks included in this bundle will remain untouched and independently purchasable.`}
        confirmLabel="Delete Bundle"
        destructive
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </AdminLayout>
  );
}
