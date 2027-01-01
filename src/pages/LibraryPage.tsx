import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { BookCover } from '../components/BookCover';
import { apiFetch, apiUrl } from '../lib/api';
import { Link } from '../lib/router';
import { formatBytes, formatDateTimeIn } from '../shared/pricing';
import type { EntitlementRecord, PublicProduct } from '../shared/types';

interface LibraryItem {
  entitlement: EntitlementRecord;
  product: PublicProduct;
  downloadCount: number;
  lastDownloadedAt: string | null;
}

export function LibraryPage() {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch<{ items: LibraryItem[] }>('/api/library')
      .then((res) => {
        if (active) setItems(res.items);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDownload = async (item: LibraryItem) => {
    setDownloadError('');
    try {
      const response = await fetch(apiUrl(`/api/library/${encodeURIComponent(item.product.id)}/download`), {
        method: 'GET',
        credentials: 'include',
        headers: { 'X-Requested-With': 'KarnBrothers' },
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({ error: 'Download denied.' }));
        setDownloadError(typeof err.error === 'string' ? err.error : 'Unable to download PDF.');
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.product.pdfOriginalName || `${item.product.slug}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setItems((prev) =>
        prev.map((x) =>
          x.entitlement.id === item.entitlement.id
            ? { ...x, downloadCount: x.downloadCount + 1, lastDownloadedAt: new Date().toISOString() }
            : x
        )
      );
    } catch {
      setDownloadError('Download failed. Please check your connection and try again.');
    }
  };

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="border-b border-[#27272A] pb-6">
          <h1 className="font-display text-3xl font-semibold text-[#F5F3EE]">My Library</h1>
          <p className="mt-1.5 text-sm text-[#A19E95]">
            Only eBooks with verified and approved entitlements appear here. Downloads are authenticated on the server each time.
          </p>
        </div>

        {downloadError && (
          <div role="alert" className="mt-6 border border-rose-500/40 bg-rose-950/20 p-4 text-sm text-rose-300">
            {downloadError}
          </div>
        )}

        {loading ? (
          <div className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2].map((n) => (
              <div key={n} className="aspect-[3/4] animate-pulse bg-[#121214]" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="mt-8 border border-[#27272A] bg-[#121214] p-12 text-center">
            <p className="font-display text-xl text-[#F5F3EE]">Your library is empty</p>
            <p className="mt-2 max-w-md mx-auto text-sm text-[#A19E95]">
              If you have already submitted a UPI reference, your eBook will appear here automatically once admin verification is complete.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                to="/"
                className="inline-flex min-h-[42px] items-center bg-[#C9A44C] px-6 text-xs font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
              >
                Browse Store
              </Link>
              <Link
                to="/orders"
                className="inline-flex min-h-[42px] items-center border border-[#27272A] px-6 text-xs font-medium text-[#F5F3EE] hover:border-[#C9A44C]"
              >
                Check Order Status
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((item) => (
              <div key={item.entitlement.id} className="flex flex-col border border-[#27272A] bg-[#121214]">
                <BookCover
                  title={item.product.title}
                  category={item.product.category}
                  imageUrl={item.product.coverImageUrl}
                  compact
                />
                <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#F5F3EE]">
                      {item.product.title}
                    </h2>
                    <p className="mt-1 text-xs text-[#A19E95]">
                      Ref {item.entitlement.orderRef} · {formatBytes(item.product.pdfSizeBytes)}
                    </p>
                    <p className="mt-1 text-xs text-[#A19E95]">
                      Downloads: <span className="tabular-nums text-[#F5F3EE]">{item.downloadCount}</span>
                      {item.lastDownloadedAt && ` · Last ${formatDateTimeIn(item.lastDownloadedAt)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownload(item)}
                    className="flex min-h-[42px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-4 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863]"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download PDF</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
