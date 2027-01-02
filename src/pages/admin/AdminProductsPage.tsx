import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Archive, Package, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { AdminLayout } from '../../components/AdminLayout';
import { ConfirmModal } from '../../components/ConfirmModal';
import { OrderStatusText } from '../../components/StatusLabel';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, ApiError } from '../../lib/api';
import { Link, useRouter } from '../../lib/router';
import { formatBytes, formatInr } from '../../shared/pricing';
import type { PublicProduct, StoreClass, StoreSubject } from '../../shared/types';

interface AdminProductRow extends PublicProduct {
  ordersCount: number;
  entitlementsCount: number;
  bundleCount?: number;
  usedInBundleTitles?: string[];
  canDelete: boolean;
}

const MAX_COVER_BYTES = 10 * 1024 * 1024;
const MAX_PDF_BYTES = 50 * 1024 * 1024;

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

function validatePdfFile(file: File): string | null {
  const allowedExt = /\.pdf$/i.test(file.name);
  if (!allowedExt) {
    return 'Book file must be a valid .pdf document.';
  }
  if (file.size > MAX_PDF_BYTES) {
    return 'PDF file must be 50 MB or smaller.';
  }
  return null;
}

function CoverThumbnail({
  title,
  imageUrl,
  size = 'sm',
}: {
  title: string;
  imageUrl?: string | null;
  size?: 'sm' | 'lg';
}) {
  const normalized = (imageUrl || '').trim();
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadState, setLoadState] = useState<{ url: string; state: 'loaded' | 'error' } | null>(
    null
  );

  const status: 'loading' | 'loaded' | 'error' = !normalized
    ? 'error'
    : loadState?.url === normalized
      ? loadState.state
      : 'loading';

  useEffect(() => {
    if (!normalized) return;
    const img = imgRef.current;
    if (img && img.complete) {
      setLoadState({
        url: normalized,
        state: img.naturalWidth > 0 ? 'loaded' : 'error',
      });
    }
  }, [normalized]);

  const dims = size === 'lg' ? 'h-48 w-36' : 'h-16 w-12';

  if (!normalized) {
    return (
      <div
        className={`${dims} flex shrink-0 flex-col items-center justify-center border border-dashed border-[#27272A] bg-[#0A0A0B] p-1 text-center text-[10px] text-[#6B6861]`}
      >
        <span>No cover</span>
      </div>
    );
  }

  return (
    <div className={`${dims} relative shrink-0 overflow-hidden border border-[#27272A] bg-[#0A0A0B]`}>
      {status === 'error' ? (
        <div className="flex h-full w-full flex-col items-center justify-center p-1 text-center text-[10px] text-amber-400">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="mt-0.5">Broken</span>
        </div>
      ) : (
        <img
          ref={imgRef}
          key={normalized}
          src={normalized}
          alt={`${title} cover`}
          onLoad={() => setLoadState({ url: normalized, state: 'loaded' })}
          onError={() => setLoadState({ url: normalized, state: 'error' })}
          className={`h-full w-full object-cover object-center ${
            status === 'loaded' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}

type TabFilter = 'ACTIVE' | 'ARCHIVED' | 'ALL';

export function AdminProductsPage() {
  const { user } = useAuth();
  const [products, setProducts] = useState<AdminProductRow[]>([]);
  const [classes, setClasses] = useState<StoreClass[]>([]);
  const [orphanFilesCount, setOrphanFilesCount] = useState(0);
  const [tab, setTab] = useState<TabFilter>('ACTIVE');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [editing, setEditing] = useState<AdminProductRow | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<AdminProductRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminProductRow | null>(null);
  const [clearDemoOpen, setClearDemoOpen] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        products: AdminProductRow[];
        classes: StoreClass[];
        subjects: StoreSubject[];
        orphanFilesCount?: number;
      }>('/api/admin/products');
      setProducts(res.products);
      setClasses(res.classes);
      setOrphanFilesCount(res.orphanFilesCount || 0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load eBooks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(
    () => ({
      active: products.filter((p) => p.status !== 'ARCHIVED').length,
      archived: products.filter((p) => p.status === 'ARCHIVED').length,
      all: products.length,
    }),
    [products]
  );

  const visibleProducts = useMemo(() => {
    if (tab === 'ACTIVE') return products.filter((p) => p.status !== 'ARCHIVED');
    if (tab === 'ARCHIVED') return products.filter((p) => p.status === 'ARCHIVED');
    return products;
  }, [products, tab]);

  const togglePublish = async (p: AdminProductRow) => {
    setError('');
    setNotice('');
    const nextStatus = p.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED';
    setBusyId(p.id);
    try {
      await apiFetch(`/api/admin/products/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`"${p.title}" is now ${nextStatus}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadPdf = async (productId: string, file: File) => {
    const validationError = validatePdfFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError('');
    setNotice('');
    setBusyId(productId);
    const fd = new FormData();
    fd.append('pdf', file);
    try {
      const res = await apiFetch<{ product: PublicProduct }>(`/api/admin/products/${productId}/pdf`, {
        method: 'POST',
        body: fd,
      });
      setNotice(`PDF uploaded for "${res.product.title}".`);
      if (editing && editing.id === productId) {
        setEditing({ ...editing, ...res.product });
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'PDF upload failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadCover = async (productId: string, file: File) => {
    const validationError = validateCoverFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError('');
    setNotice('');
    setBusyId(productId);
    const fd = new FormData();
    fd.append('cover', file);
    try {
      const res = await apiFetch<{ product: PublicProduct }>(
        `/api/admin/products/${productId}/cover`,
        { method: 'POST', body: fd }
      );
      setNotice(`Cover image saved for "${res.product.title}".`);
      if (editing && editing.id === productId) {
        setEditing({ ...editing, ...res.product });
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cover upload failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveCover = async (productId: string) => {
    setError('');
    setNotice('');
    setBusyId(productId);
    try {
      const res = await apiFetch<{ product: PublicProduct }>(
        `/api/admin/products/${productId}/cover`,
        { method: 'DELETE' }
      );
      setNotice(`Cover image removed for "${res.product.title}".`);
      if (editing && editing.id === productId) {
        setEditing({ ...editing, ...res.product });
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove cover image.');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async () => {
    if (!archiveTarget) return;
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/products/${archiveTarget.id}/archive`, { method: 'POST' });
      setNotice(`Archived "${archiveTarget.title}". Existing purchases remain valid.`);
      setArchiveTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Archive failed.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/products/${deleteTarget.id}`, { method: 'DELETE' });
      setNotice(`Deleted "${deleteTarget.title}" and cleaned up its uploaded files.`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Delete failed.');
      setDeleteTarget(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/products/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editing.title,
          subtitle: editing.subtitle,
          category: editing.category,
          description: editing.description,
          priceInr: Number(editing.priceInr),
          salePriceInr: editing.salePriceInr ? Number(editing.salePriceInr) : null,
          classId: editing.classId,
        }),
      });
      setNotice(`Saved changes to "${editing.title}".`);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Save failed.');
    }
  };

  const handleClearDemo = async () => {
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/seed/clear-demo', { method: 'POST' });
      setNotice('Unpurchased seed items removed.');
      setClearDemoOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove seed items.');
    }
  };

  const handleCleanupStorage = async () => {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ removedMediaCount: number; removedPdfCount: number }>(
        '/api/admin/maintenance/cleanup',
        { method: 'POST' }
      );
      setNotice(
        `Storage cleaned: removed ${res.removedMediaCount} unused cover/media file(s) and ${res.removedPdfCount} unused PDF file(s).`
      );
      setCleanupOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Storage cleanup failed.');
      setCleanupOpen(false);
    }
  };

  const isMasterAdmin = user?.adminProfile?.role === 'MASTER_ADMIN';
  const hasDeletableSeed = products.some((p) => p.isDemoSeed && p.canDelete);

  return (
    <AdminLayout
      title="eBook Management"
      subtitle="Upload PDFs and cover images cleanly, verify live thumbnails, and manage active catalog editions."
      action={
        <div className="flex flex-wrap items-center gap-3">
          {isMasterAdmin && orphanFilesCount > 0 && (
            <button
              type="button"
              onClick={() => setCleanupOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 border border-amber-500/40 px-4 text-xs font-medium text-amber-300 hover:border-amber-400"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clean Unused Files ({orphanFilesCount})</span>
            </button>
          )}
          {isMasterAdmin && hasDeletableSeed && (
            <button
              type="button"
              onClick={() => setClearDemoOpen(true)}
              className="min-h-[40px] border border-[#27272A] px-4 text-xs font-medium text-[#A19E95] hover:border-rose-500 hover:text-rose-300"
            >
              Remove Seed Items
            </button>
          )}
          <Link
            to="/admin/bundles"
            className="inline-flex min-h-[40px] items-center gap-2 border border-[#27272A] px-4 text-xs font-medium text-[#E2C87B] hover:border-[#C9A44C]"
          >
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Combos &amp; Bundles</span>
          </Link>
          <Link
            to="/admin/products/new"
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add eBook</span>
          </Link>
        </div>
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

      {/* Clean status filter tabs */}
      <div className="mb-5 flex flex-wrap items-center gap-6 border-b border-[#27272A] text-xs font-medium">
        {(
          [
            { key: 'ACTIVE', label: `Active (${counts.active})` },
            { key: 'ARCHIVED', label: `Archived (${counts.archived})` },
            { key: 'ALL', label: `All (${counts.all})` },
          ] as Array<{ key: TabFilter; label: string }>
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`-mb-px border-b-2 pb-3 transition-colors ${
              tab === item.key
                ? 'border-[#C9A44C] text-[#E2C87B]'
                : 'border-transparent text-[#A19E95] hover:text-[#F5F3EE]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-56 animate-pulse bg-[#121214]" />
      ) : visibleProducts.length === 0 ? (
        <div className="border border-[#27272A] bg-[#121214] p-12 text-center">
          <p className="font-display text-xl text-[#F5F3EE]">
            {tab === 'ACTIVE' ? 'No active eBooks yet' : 'No eBooks in this view'}
          </p>
          <p className="mt-2 text-xs text-[#A19E95]">
            {tab === 'ACTIVE'
              ? 'Click “Add eBook” to upload a book PDF and its cover image cleanly.'
              : 'Switch tabs to view other books.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#27272A]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#27272A] bg-[#121214] text-xs font-medium text-[#A19E95]">
              <tr>
                <th className="px-4 py-3.5">Cover</th>
                <th className="px-4 py-3.5">eBook</th>
                <th className="px-4 py-3.5">Class</th>
                <th className="px-4 py-3.5">Price</th>
                <th className="px-4 py-3.5">PDF</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {visibleProducts.map((p) => (
                <tr key={p.id} className="hover:bg-[#121214]/50">
                  <td className="px-4 py-3">
                    <CoverThumbnail title={p.title} imageUrl={p.coverImageUrl} />
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-medium text-[#F5F3EE]">{p.title}</p>
                    <p className="mt-0.5 text-xs text-[#A19E95]">
                      {p.category}
                      {p.ordersCount > 0 ? ` · ${p.ordersCount} order(s)` : ''}
                    </p>
                    {(p.bundleCount || 0) > 0 && (
                      <p
                        className="mt-0.5 text-[11px] text-[#E2C87B]"
                        title={(p.usedInBundleTitles || []).join(', ')}
                      >
                        Used in {p.bundleCount} bundle{p.bundleCount === 1 ? '' : 's'}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-4 text-xs text-[#D8D4C9] whitespace-nowrap">
                    {classes.find((c) => c.id === p.classId)?.name || p.classId}
                  </td>
                  <td className="px-4 py-4 tabular-nums text-[#F5F3EE] whitespace-nowrap">
                    {formatInr(p.effectivePriceInr)}
                  </td>
                  <td className="px-4 py-4 text-xs text-[#A19E95] whitespace-nowrap">
                    {p.hasPdfFile ? formatBytes(p.pdfSizeBytes) : 'Missing'}
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    <OrderStatusText status={p.status} />
                  </td>
                  <td className="px-4 py-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => setEditing({ ...p })}
                        className="text-[#E2C87B] hover:underline disabled:opacity-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => togglePublish(p)}
                        className="text-[#D8D4C9] hover:text-[#F5F3EE] disabled:opacity-50"
                      >
                        {p.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                      </button>
                      <label className="cursor-pointer text-[#A19E95] hover:text-[#F5F3EE]">
                        PDF
                        <input
                          type="file"
                          accept=".pdf,application/pdf"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void handleUploadPdf(p.id, f);
                          }}
                        />
                      </label>
                      <label className="cursor-pointer text-[#A19E95] hover:text-[#F5F3EE]">
                        Cover
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void handleUploadCover(p.id, f);
                          }}
                        />
                      </label>
                      {p.status !== 'ARCHIVED' && (
                        <button
                          type="button"
                          onClick={() => setArchiveTarget(p)}
                          aria-label={`Archive ${p.title}`}
                          className="text-amber-400 hover:text-amber-300"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {p.canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          aria-label={`Delete ${p.title}`}
                          className="text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit Modal with live Cover & PDF controls */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-2xl space-y-5 border border-[#27272A] bg-[#121214] p-6"
          >
            <h2 className="font-display text-2xl font-semibold text-[#F5F3EE]">Edit eBook</h2>

            <div className="flex flex-col gap-5 sm:flex-row">
              <div className="flex shrink-0 flex-col items-center gap-2">
                <CoverThumbnail title={editing.title} imageUrl={editing.coverImageUrl} size="lg" />
                <label className="inline-flex min-h-[34px] w-36 cursor-pointer items-center justify-center gap-1.5 border border-[#C9A44C]/60 px-2 text-[11px] font-medium text-[#E2C87B] hover:border-[#C9A44C]">
                  <Upload className="h-3 w-3" aria-hidden="true" />
                  <span>{editing.coverImageUrl ? 'Replace Cover' : 'Upload Cover'}</span>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleUploadCover(editing.id, f);
                    }}
                  />
                </label>
                {editing.coverImageUrl && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveCover(editing.id)}
                    className="text-[11px] text-rose-400 hover:underline"
                  >
                    Remove Cover
                  </button>
                )}
              </div>

              <div className="grid flex-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#A19E95]">Title</label>
                  <input
                    value={editing.title}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    required
                    className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A19E95]">Class</label>
                  <select
                    value={editing.classId}
                    onChange={(e) => setEditing({ ...editing, classId: e.target.value })}
                    className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#A19E95]">Category</label>
                  <input
                    value={editing.category}
                    onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                    required
                    className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A19E95]">Price (INR)</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.priceInr}
                    onChange={(e) => setEditing({ ...editing, priceInr: Number(e.target.value) })}
                    required
                    className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A19E95]">Sale Price (optional)</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.salePriceInr ?? ''}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        salePriceInr: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="mt-1 min-h-[40px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#A19E95]">Description</label>
                  <textarea
                    rows={3}
                    value={editing.description}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    required
                    className="mt-1 w-full border border-[#27272A] bg-[#0A0A0B] p-3 text-sm text-[#F5F3EE]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27272A] pt-4">
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 border border-[#27272A] px-3 text-xs text-[#D8D4C9] hover:border-[#C9A44C]">
                <Upload className="h-3.5 w-3.5 text-[#C9A44C]" aria-hidden="true" />
                <span>{editing.hasPdfFile ? 'Replace PDF' : 'Upload PDF'}</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleUploadPdf(editing.id, f);
                  }}
                />
              </label>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="min-h-[40px] border border-[#27272A] px-4 text-xs text-[#F5F3EE]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] bg-[#C9A44C] px-5 text-xs font-semibold text-[#0A0A0B]"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(archiveTarget)}
        title="Archive this eBook?"
        message={`"${archiveTarget?.title}" will be hidden from browsing. Existing customer purchases and My Library downloads remain intact.`}
        confirmLabel="Archive eBook"
        destructive
        onConfirm={handleArchive}
        onCancel={() => setArchiveTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Permanently delete this eBook?"
        message={`"${deleteTarget?.title}" has no orders or library entitlements. Deleting it also removes its uploaded cover image and PDF file.`}
        confirmLabel="Delete eBook"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmModal
        open={clearDemoOpen}
        title="Remove unused seed eBooks?"
        message="This removes unpurchased initial seed items while preserving any book linked to existing customer orders."
        confirmLabel="Remove Seed Items"
        destructive
        onConfirm={handleClearDemo}
        onCancel={() => setClearDemoOpen(false)}
      />

      <ConfirmModal
        open={cleanupOpen}
        title="Clean unused storage files?"
        message={`This safely deletes ${orphanFilesCount} unreferenced PDF/cover file(s) from storage. Payment proofs and files linked to active books or orders are never touched.`}
        confirmLabel="Clean Unused Files"
        destructive
        onConfirm={handleCleanupStorage}
        onCancel={() => setCleanupOpen(false)}
      />
    </AdminLayout>
  );
}

export function AdminNewProductPage() {
  const { navigate } = useRouter();
  const [classes, setClasses] = useState<StoreClass[]>([]);
  const [subjects, setSubjects] = useState<StoreSubject[]>([]);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [classId, setClassId] = useState('class-9');
  const [subjectId, setSubjectId] = useState('');
  const [category, setCategory] = useState('Sample Papers');
  const [priceInr, setPriceInr] = useState('49');
  const [salePriceInr, setSalePriceInr] = useState('');
  const [pageCount, setPageCount] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED'>('PUBLISHED');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const createdProductIdRef = useRef<string | null>(null);
  const pdfUploadedRef = useRef(false);
  const coverUploadedRef = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ classes: StoreClass[]; subjects: StoreSubject[] }>('/api/admin/products')
      .then((res) => {
        setClasses(res.classes);
        setSubjects(res.subjects);
        if (res.classes[0]) setClassId(res.classes[0].id);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Failed to load classes and subjects.');
      });
  }, []);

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

  const handleCoverPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    const err = validateCoverFile(file);
    if (err) {
      setError(err);
      return;
    }
    setError('');
    coverUploadedRef.current = false;
    setCoverFile(file);
  };

  const handlePdfPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    const err = validatePdfFile(file);
    if (err) {
      setError(err);
      return;
    }
    setError('');
    pdfUploadedRef.current = false;
    setPdfFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (pdfFile) {
      const pdfErr = validatePdfFile(pdfFile);
      if (pdfErr) {
        setError(pdfErr);
        return;
      }
    }
    if (coverFile) {
      const covErr = validateCoverFile(coverFile);
      if (covErr) {
        setError(covErr);
        return;
      }
    }

    setBusy(true);
    try {
      // Reuse created productId on retry so failed cover/PDF uploads never create duplicate books
      let productId = createdProductIdRef.current;
      if (!productId) {
        const created = await apiFetch<{ product: PublicProduct }>('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify({
            title,
            subtitle,
            classId,
            subjectId: subjectId || null,
            category,
            priceInr: Number(priceInr),
            salePriceInr: salePriceInr ? Number(salePriceInr) : null,
            pageCount: pageCount ? Number(pageCount) : null,
            description,
            status,
          }),
        });
        productId = created.product.id;
        createdProductIdRef.current = productId;
      }

      if (pdfFile && !pdfUploadedRef.current) {
        const fd = new FormData();
        fd.append('pdf', pdfFile);
        await apiFetch(`/api/admin/products/${productId}/pdf`, { method: 'POST', body: fd });
        pdfUploadedRef.current = true;
      }

      if (coverFile && !coverUploadedRef.current) {
        const fd = new FormData();
        fd.append('cover', coverFile);
        await apiFetch(`/api/admin/products/${productId}/cover`, { method: 'POST', body: fd });
        coverUploadedRef.current = true;
      }

      navigate('/admin/products');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to save eBook or upload files. Click Retry to finish without creating duplicates.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminLayout
      title="Add New eBook"
      subtitle="Create and publish a new digital edition with live cover preview before saving."
    >
      <div className="grid gap-8 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="space-y-5 border border-[#27272A] bg-[#121214] p-6 lg:col-span-8"
        >
          {error && (
            <div role="alert" className="border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="new-title" className="block text-xs text-[#D8D4C9]">
                Title *
              </label>
              <input
                id="new-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Science Most Probable Questions"
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="new-subtitle" className="block text-xs text-[#D8D4C9]">
                Subtitle
              </label>
              <input
                id="new-subtitle"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Short edition summary"
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE]"
              />
            </div>
            <div>
              <label htmlFor="new-class" className="block text-xs text-[#D8D4C9]">
                Class *
              </label>
              <select
                id="new-class"
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="new-subject" className="block text-xs text-[#D8D4C9]">
                Subject
              </label>
              <select
                id="new-subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              >
                <option value="">General / All Subjects</option>
                {subjects
                  .filter((s) => s.classId === classId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label htmlFor="new-category" className="block text-xs text-[#D8D4C9]">
                Category *
              </label>
              <input
                id="new-category"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE]"
              />
            </div>
            <div>
              <label htmlFor="new-status" className="block text-xs text-[#D8D4C9]">
                Publish Status
              </label>
              <select
                id="new-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'DRAFT' | 'PUBLISHED')}
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3 text-sm text-[#F5F3EE]"
              >
                <option value="PUBLISHED">Published (live immediately)</option>
                <option value="DRAFT">Draft (hidden)</option>
              </select>
            </div>
            <div>
              <label htmlFor="new-price" className="block text-xs text-[#D8D4C9]">
                Price (INR) *
              </label>
              <input
                id="new-price"
                type="number"
                min={0}
                required
                value={priceInr}
                onChange={(e) => setPriceInr(e.target.value)}
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE]"
              />
            </div>
            <div>
              <label htmlFor="new-sale" className="block text-xs text-[#D8D4C9]">
                Sale Price (optional)
              </label>
              <input
                id="new-sale"
                type="number"
                min={0}
                value={salePriceInr}
                onChange={(e) => setSalePriceInr(e.target.value)}
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE]"
              />
            </div>
            <div>
              <label htmlFor="new-pages" className="block text-xs text-[#D8D4C9]">
                Page Count (optional)
              </label>
              <input
                id="new-pages"
                type="number"
                min={1}
                value={pageCount}
                onChange={(e) => setPageCount(e.target.value)}
                className="mt-1 min-h-[42px] w-full border border-[#27272A] bg-[#0A0A0B] px-3.5 text-sm text-[#F5F3EE]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="new-desc" className="block text-xs text-[#D8D4C9]">
              Description *
            </label>
            <textarea
              id="new-desc"
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full border border-[#27272A] bg-[#0A0A0B] p-3.5 text-sm text-[#F5F3EE]"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className="block text-xs text-[#D8D4C9]">Private eBook PDF (.pdf, max 50MB)</span>
              <label className="mt-1 flex min-h-[44px] cursor-pointer items-center gap-2 border border-dashed border-[#27272A] bg-[#0A0A0B] px-3 text-xs text-[#A19E95] hover:border-[#C9A44C]">
                <Upload className="h-4 w-4 shrink-0 text-[#C9A44C]" />
                <span className="truncate">{pdfFile ? pdfFile.name : 'Choose PDF file…'}</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  className="sr-only"
                  onChange={handlePdfPick}
                />
              </label>
            </div>
            <div>
              <span className="block text-xs text-[#D8D4C9]">Cover Image (PNG/JPG/WebP, max 10MB)</span>
              <label className="mt-1 flex min-h-[44px] cursor-pointer items-center gap-2 border border-dashed border-[#27272A] bg-[#0A0A0B] px-3 text-xs text-[#A19E95] hover:border-[#C9A44C]">
                <Upload className="h-4 w-4 shrink-0 text-[#C9A44C]" />
                <span className="truncate">{coverFile ? coverFile.name : 'Choose cover image…'}</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={handleCoverPick}
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Link
              to="/admin/products"
              className="inline-flex min-h-[42px] items-center border border-[#27272A] px-5 text-xs text-[#F5F3EE]"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863] disabled:opacity-60"
            >
              {busy
                ? 'Saving…'
                : createdProductIdRef.current
                  ? 'Retry File Upload'
                  : 'Create eBook'}
            </button>
          </div>
        </form>

        {/* Live Cover Preview */}
        <aside className="border border-[#27272A] bg-[#121214] p-6 lg:col-span-4">
          <p className="text-xs font-semibold tracking-[0.12em] text-[#E2C87B] uppercase">
            Cover Preview
          </p>
          <div className="mt-4 aspect-[3/4] w-full overflow-hidden border border-[#27272A] bg-[#0A0A0B]">
            {coverPreviewUrl ? (
              <img
                src={coverPreviewUrl}
                alt="Selected book cover preview"
                className="h-full w-full object-cover object-center"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center text-xs text-[#6B6861]">
                <p>Select a cover image to preview exactly how it will appear on the store.</p>
              </div>
            )}
          </div>
          {coverFile && (
            <button
              type="button"
              onClick={() => {
                coverUploadedRef.current = false;
                setCoverFile(null);
              }}
              className="mt-3 text-xs text-rose-400 hover:underline"
            >
              Remove selected cover
            </button>
          )}
        </aside>
      </div>
    </AdminLayout>
  );
}
