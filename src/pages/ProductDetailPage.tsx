import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { BookCover } from '../components/BookCover';
import { apiFetch, ApiError } from '../lib/api';
import { Link } from '../lib/router';
import { formatBytes, formatInr } from '../shared/pricing';
import type { PublicProduct, StoreClass, StoreSubject } from '../shared/types';

export function ProductDetailPage({ productId }: { productId: string }) {
  const [data, setData] = useState<{
    product: PublicProduct;
    storeClass: StoreClass | null;
    subject: StoreSubject | null;
    owned: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<{
      product: PublicProduct;
      storeClass: StoreClass | null;
      subject: StoreSubject | null;
      owned: boolean;
    }>(`/api/store/products/${encodeURIComponent(productId)}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Could not load eBook.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const product = data?.product;

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Link
          to={data?.storeClass ? `/class/${data.storeClass.id}` : '/'}
          className="inline-flex items-center gap-2 text-xs text-[#A19E95] transition-colors hover:text-[#F5F3EE]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to {data?.storeClass?.name || 'Catalogue'}</span>
        </Link>

        {loading ? (
          <div className="mt-8 grid gap-10 lg:grid-cols-12">
            <div className="aspect-[3/4] animate-pulse bg-[#121214] lg:col-span-5" />
            <div className="space-y-4 lg:col-span-7">
              <div className="h-8 w-2/3 animate-pulse bg-[#121214]" />
              <div className="h-24 w-full animate-pulse bg-[#121214]" />
            </div>
          </div>
        ) : error || !product ? (
          <div className="mt-8 border border-rose-500/40 bg-rose-950/20 p-8 text-sm text-rose-300">
            {error || 'eBook not found.'}
          </div>
        ) : (
          <div className="mt-8 grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="lg:sticky lg:top-24">
                <BookCover
                  title={product.title}
                  subtitle={product.subtitle}
                  category={product.category}
                  classNameLabel={(data.storeClass?.name || 'KARN BROTHERS').toUpperCase()}
                  imageUrl={product.coverImageUrl}
                />
              </div>
            </div>

            <div className="flex flex-col lg:col-span-7">
              <p className="text-xs text-[#E2C87B]">
                <span>{data.storeClass?.name || 'Academic'}</span>
                {data.subject && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>{data.subject.name}</span>
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span>{product.category}</span>
              </p>

              <h1 className="mt-3 font-display text-4xl font-semibold text-[#F5F3EE] text-balance">
                {product.title}
              </h1>
              {product.subtitle && (
                <p className="mt-2 text-base text-[#D8D4C9]">{product.subtitle}</p>
              )}

              {/* Contiguous Purchase Module */}
              <div className="mt-8 border border-[#27272A] bg-[#121214] p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                  <div className="flex items-baseline gap-3 tabular-nums">
                    <span className="font-display text-3xl font-semibold text-[#F5F3EE]">
                      {formatInr(product.effectivePriceInr)}
                    </span>
                    {product.salePriceInr !== null && product.salePriceInr < product.priceInr && (
                      <span className="text-sm text-[#6B6861] line-through">
                        {formatInr(product.priceInr)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#A19E95]">
                    Digital PDF · {product.language}
                    {product.pageCount ? ` · ${product.pageCount} pages` : ''}
                  </p>
                </div>

                {product.isDemoSeed && (
                  <p className="mt-3 border-t border-[#27272A] pt-3 text-xs text-[#A19E95]">
                    Initial catalog edition. Preview PDF included until the publisher uploads the final volume.
                  </p>
                )}

                <div className="mt-6">
                  {data.owned ? (
                    <Link
                      to="/library"
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-6 text-sm font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
                    >
                      <span>Open in My Library</span>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  ) : (
                    <Link
                      to={`/checkout/${product.id}`}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-6 text-sm font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
                    >
                      <span>Proceed to Checkout — {formatInr(product.effectivePriceInr)}</span>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  )}
                </div>

                <p className="mt-3 text-center text-xs text-[#A19E95]">
                  Manual UPI payment verification · Coupons accepted at checkout
                </p>
              </div>

              <div className="mt-10 space-y-6">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                    About this edition
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-[#D8D4C9]">
                    {product.description}
                  </p>
                </div>

                {product.highlights.length > 0 && (
                  <div className="border-t border-[#27272A] pt-6">
                    <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                      What is included
                    </h2>
                    <ul className="mt-4 space-y-2.5">
                      {product.highlights.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 text-sm text-[#D8D4C9]">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#C9A44C]" aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4 border-t border-[#27272A] pt-6 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-[#A19E95]">Format</p>
                    <p className="mt-1 font-medium text-[#F5F3EE]">Protected PDF</p>
                  </div>
                  <div>
                    <p className="text-[#A19E95]">File size</p>
                    <p className="mt-1 font-medium tabular-nums text-[#F5F3EE]">
                      {formatBytes(product.pdfSizeBytes)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#A19E95]">Delivery</p>
                    <p className="mt-1 font-medium text-[#F5F3EE]">My Library after verification</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
