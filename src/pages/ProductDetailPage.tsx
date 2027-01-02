import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Package,
  ShoppingCart,
} from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { BookCover } from '../components/BookCover';
import { useCart } from '../context/CartContext';
import { apiFetch, ApiError } from '../lib/api';
import { Link } from '../lib/router';
import { formatBundleTypeLabel, formatBytes, formatInr } from '../shared/pricing';
import type { PublicProduct, StoreClass, StoreSubject } from '../shared/types';

export function ProductDetailPage({ productId }: { productId: string }) {
  const { addToCart, isInCart } = useCart();
  const [data, setData] = useState<{
    product: PublicProduct;
    storeClass: StoreClass | null;
    subject: StoreSubject | null;
    owned: boolean;
    ownedIncludedIds?: string[];
    relatedBundles?: PublicProduct[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cartBusy, setCartBusy] = useState(false);
  const [cartFeedback, setCartFeedback] = useState<{
    ok: boolean;
    hasOverlap?: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setCartFeedback(null);
    apiFetch<{
      product: PublicProduct;
      storeClass: StoreClass | null;
      subject: StoreSubject | null;
      owned: boolean;
      ownedIncludedIds?: string[];
      relatedBundles?: PublicProduct[];
    }>(`/api/store/products/${encodeURIComponent(productId)}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Could not load product.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const product = data?.product;
  const isBundle = product?.productType === 'BUNDLE';
  const inCart = product ? isInCart(product.id) : false;

  const handleAddToCart = async (targetId: string) => {
    setCartBusy(true);
    setCartFeedback(null);
    const res = await addToCart(targetId);
    setCartFeedback(res);
    setCartBusy(false);
  };

  const hasBundleSavings =
    isBundle &&
    typeof product?.combinedIndividualPriceInr === 'number' &&
    typeof product?.savingsInr === 'number' &&
    product.savingsInr > 0;

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Link
          to={data?.storeClass ? `/class/${data.storeClass.id}` : '/'}
          className="inline-flex items-center gap-2 text-xs text-[#A19E95] transition-colors hover:text-[#F5F3EE]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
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
            {error || 'Product not found.'}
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
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#E2C87B]">
                {isBundle && (
                  <span className="inline-flex items-center gap-1 border border-[#C9A44C]/60 bg-[#C9A44C]/10 px-2 py-0.5 text-[10px] font-semibold tracking-[0.12em] uppercase">
                    <Package className="h-3 w-3" aria-hidden="true" />
                    <span>{formatBundleTypeLabel(product.bundleType)}</span>
                  </span>
                )}
                <span>{data.storeClass?.name || 'Academic'}</span>
                {data.subject && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>{data.subject.name}</span>
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span>{isBundle ? `${product.includedProducts?.length || product.includedProductIds.length} eBooks` : product.category}</span>
              </div>

              <h1 className="mt-3 font-display text-3xl font-semibold text-[#F5F3EE] text-balance sm:text-4xl">
                {product.title}
              </h1>
              {product.subtitle && (
                <p className="mt-2 text-base text-[#D8D4C9]">{product.subtitle}</p>
              )}

              {/* Contiguous Purchase Module */}
              <div className="mt-8 border border-[#27272A] bg-[#121214] p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                  <div className="flex flex-wrap items-baseline gap-3 tabular-nums">
                    <span className="font-display text-3xl font-semibold text-[#E2C87B]">
                      {formatInr(product.effectivePriceInr)}
                    </span>
                    {hasBundleSavings ? (
                      <>
                        <span className="text-sm text-[#6B6861] line-through">
                          {formatInr(product.combinedIndividualPriceInr!)}
                        </span>
                        <span className="text-xs font-semibold text-emerald-400">
                          Save {formatInr(product.savingsInr!)}
                          {product.discountPercent ? ` (${product.discountPercent}% OFF)` : ''}
                        </span>
                      </>
                    ) : (
                      product.salePriceInr !== null &&
                      product.salePriceInr < product.priceInr && (
                        <span className="text-sm text-[#6B6861] line-through">
                          {formatInr(product.priceInr)}
                        </span>
                      )
                    )}
                  </div>
                  <p className="text-xs text-[#A19E95]">
                    {isBundle
                      ? `${product.includedProducts?.length || product.includedProductIds.length} Digital PDFs`
                      : `Digital PDF · ${product.language}${product.pageCount ? ` · ${product.pageCount} pages` : ''}`}
                  </p>
                </div>

                {isBundle && hasBundleSavings && (
                  <p className="mt-2 text-xs text-[#A19E95]">
                    Combined individual price:{' '}
                    <span className="tabular-nums text-[#D8D4C9]">
                      {formatInr(product.combinedIndividualPriceInr!)}
                    </span>{' '}
                    · Bundle price:{' '}
                    <span className="tabular-nums text-[#E2C87B]">
                      {formatInr(product.effectivePriceInr)}
                    </span>{' '}
                    · You save{' '}
                    <span className="tabular-nums text-emerald-400">
                      {formatInr(product.savingsInr!)}
                    </span>
                  </p>
                )}

                {isBundle && (data.ownedIncludedIds?.length || 0) > 0 && !data.owned && (
                  <div className="mt-3 flex items-start gap-2 border border-amber-500/40 bg-amber-950/20 p-3 text-xs text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                    <span>
                      You already own {data.ownedIncludedIds!.length} of the included eBooks in My Library.
                      You can still purchase this bundle to unlock the remaining book(s), or buy them individually.
                    </span>
                  </div>
                )}

                <div className="mt-6">
                  {data.owned ? (
                    <Link
                      to="/library"
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-6 text-sm font-semibold text-[#0A0A0B] hover:bg-[#D8B863]"
                    >
                      <span>{isBundle ? 'All Included eBooks in My Library' : 'Open in My Library'}</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Link
                        to={`/checkout/${product.id}`}
                        className="flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#C9A44C] px-5 text-sm font-semibold text-[#0A0A0B] transition-colors hover:bg-[#D8B863]"
                      >
                        <span>BUY NOW</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      {inCart ? (
                        <Link
                          to="/cart"
                          className="flex min-h-[46px] w-full items-center justify-center gap-2 border border-[#C9A44C] bg-[#C9A44C]/10 px-5 text-sm font-semibold text-[#E2C87B] transition-colors hover:bg-[#C9A44C]/20"
                        >
                          <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                          <span>In Cart — View Cart</span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          disabled={cartBusy}
                          onClick={() => void handleAddToCart(product.id)}
                          className="flex min-h-[46px] w-full items-center justify-center gap-2 border border-[#C9A44C] px-5 text-sm font-semibold text-[#E2C87B] transition-colors hover:bg-[#C9A44C] hover:text-[#0A0A0B] disabled:opacity-50"
                        >
                          <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                          <span>{cartBusy ? 'Adding…' : 'ADD TO CART'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {cartFeedback && (
                  <div
                    role={cartFeedback.ok ? 'status' : 'alert'}
                    className={`mt-4 flex flex-wrap items-center justify-between gap-2 border p-3 text-xs ${
                      !cartFeedback.ok
                        ? 'border-rose-500/40 bg-rose-950/20 text-rose-300'
                        : cartFeedback.hasOverlap
                          ? 'border-amber-500/40 bg-amber-950/20 text-amber-200'
                          : 'border-emerald-500/40 bg-emerald-950/20 text-emerald-300'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {cartFeedback.ok && (
                        cartFeedback.hasOverlap ? (
                          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                        )
                      )}
                      <span>{cartFeedback.message}</span>
                    </span>
                    {cartFeedback.ok && (
                      <Link
                        to="/cart"
                        className="shrink-0 font-semibold text-[#E2C87B] underline"
                      >
                        Go to Cart
                      </Link>
                    )}
                  </div>
                )}

                <p className="mt-3 text-center text-xs text-[#A19E95]">
                  Manual UPI payment verification · Coupons accepted on single &amp; multi-product carts
                </p>
              </div>

              {/* Included eBooks inside Bundle */}
              {isBundle && product.includedProducts && product.includedProducts.length > 0 && (
                <div className="mt-8 border border-[#27272A] bg-[#121214] p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                      Included eBooks ({product.includedProducts.length})
                    </h2>
                    <span className="text-xs text-[#A19E95]">
                      Each eBook unlocks separately in My Library after payment approval
                    </span>
                  </div>
                  <div className="mt-4 divide-y divide-[#27272A]">
                    {product.includedProducts.map((book) => {
                      const alreadyOwnBook = Boolean(data.ownedIncludedIds?.includes(book.id));
                      return (
                        <div key={book.id} className="flex items-center gap-4 py-3.5">
                          <Link to={`/product/${book.id}`} className="w-12 shrink-0">
                            <BookCover title={book.title} imageUrl={book.coverImageUrl} compact />
                          </Link>
                          <div className="min-w-0 flex-1">
                            <Link
                              to={`/product/${book.id}`}
                              className="line-clamp-2 text-sm font-medium text-[#F5F3EE] hover:text-[#E2C87B]"
                            >
                              {book.title}
                            </Link>
                            <p className="mt-0.5 text-xs text-[#A19E95]">
                              {book.category}
                              {alreadyOwnBook && (
                                <span className="ml-2 font-medium text-emerald-400">· Already in Library</span>
                              )}
                            </p>
                          </div>
                          <div className="shrink-0 text-right text-xs tabular-nums">
                            <p className="text-[#D8D4C9]">{formatInr(book.effectivePriceInr)}</p>
                            <p className="text-[11px] text-[#6B6861]">Individual</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="mt-10 space-y-6">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                    About this {isBundle ? 'bundle' : 'edition'}
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-[#D8D4C9]">
                    {product.description || 'Comprehensive digital study pack curated by KARN BROTHERS.'}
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

                {!isBundle && (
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
                )}

                {/* Related Bundles containing this individual eBook */}
                {!isBundle && data.relatedBundles && data.relatedBundles.length > 0 && (
                  <div className="border-t border-[#27272A] pt-8">
                    <h2 className="font-display text-xl font-semibold text-[#F5F3EE]">
                      Save More with a Combo Pack
                    </h2>
                    <p className="mt-1 text-xs text-[#A19E95]">
                      This eBook is also available inside these discounted bundles.
                    </p>
                    <div className="mt-4 space-y-3">
                      {data.relatedBundles.map((bundle) => (
                        <Link
                          key={bundle.id}
                          to={`/product/${bundle.id}`}
                          className="flex items-center gap-4 border border-[#C9A44C]/30 bg-[#121214] p-4 transition-colors hover:border-[#C9A44C]"
                        >
                          <div className="w-14 shrink-0">
                            <BookCover title={bundle.title} imageUrl={bundle.coverImageUrl} compact />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-semibold tracking-[0.12em] text-[#E2C87B] uppercase">
                              {formatBundleTypeLabel(bundle.bundleType)} · {bundle.includedProductIds.length} eBooks
                            </p>
                            <p className="mt-0.5 line-clamp-1 font-display text-lg font-semibold text-[#F5F3EE]">
                              {bundle.title}
                            </p>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="text-base font-semibold text-[#E2C87B]">
                              {formatInr(bundle.effectivePriceInr)}
                            </p>
                            {typeof bundle.combinedIndividualPriceInr === 'number' &&
                              (bundle.savingsInr || 0) > 0 && (
                                <p className="text-[11px] text-emerald-400">
                                  Save {formatInr(bundle.savingsInr!)}
                                </p>
                              )}
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
