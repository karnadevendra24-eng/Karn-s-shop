import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FileText,
  GraduationCap,
  Layers,
  Map as MapIcon,
  Package,
  Tablet,
} from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { BookCover } from '../components/BookCover';
import { apiFetch } from '../lib/api';
import { Link } from '../lib/router';
import { formatBundleTypeLabel, formatInr } from '../shared/pricing';
import type { PublicProduct, PublicStoreSettings, StoreClass, StoreSubject } from '../shared/types';

export interface StoreBootstrapPayload {
  settings: PublicStoreSettings;
  classes: StoreClass[];
  subjects: StoreSubject[];
  products: PublicProduct[];
  ownedProductIds: string[];
}

interface ClassVisualStyle {
  gradient: string;
  Icon: typeof BookOpen;
}

const CLASS_STYLE_BY_NUMBER: Record<number, ClassVisualStyle> = {
  6: { gradient: 'from-[#065F5B] via-[#0D9488] to-[#14B8A6]', Icon: BookOpen },
  7: { gradient: 'from-[#1E40AF] via-[#2563EB] to-[#3B82F6]', Icon: Tablet },
  8: { gradient: 'from-[#065F46] via-[#059669] to-[#10B981]', Icon: BookOpen },
  9: { gradient: 'from-[#9A3412] via-[#C2410C] to-[#F97316]', Icon: MapIcon },
  10: { gradient: 'from-[#5B21B6] via-[#7C3AED] to-[#A855F7]', Icon: GraduationCap },
  11: { gradient: 'from-[#92400E] via-[#C2410C] to-[#EA580C]', Icon: FileText },
  12: { gradient: 'from-[#1E3A5F] via-[#2B4F8E] to-[#4A70B5]', Icon: Layers },
};

const FALLBACK_STYLES: ClassVisualStyle[] = [
  CLASS_STYLE_BY_NUMBER[9],
  CLASS_STYLE_BY_NUMBER[10],
  CLASS_STYLE_BY_NUMBER[11],
  CLASS_STYLE_BY_NUMBER[12],
  CLASS_STYLE_BY_NUMBER[6],
  CLASS_STYLE_BY_NUMBER[7],
  CLASS_STYLE_BY_NUMBER[8],
];

function extractClassNumber(cls: StoreClass, idx: number): number | null {
  const match = `${cls.name} ${cls.slug}`.match(/\d+/);
  if (match) {
    const n = Number.parseInt(match[0], 10);
    if (Number.isFinite(n) && n > 0 && n < 100) return n;
  }
  return idx + 1;
}

function formatOrdinalClassTitle(name: string): string {
  const trimmed = name.trim();
  const m = trimmed.match(/^(Class\s+)(\d+)$/i);
  if (!m) return trimmed;
  const n = Number.parseInt(m[2], 10);
  const mod100 = n % 100;
  let suffix = 'th';
  if (mod100 < 11 || mod100 > 13) {
    if (n % 10 === 1) suffix = 'st';
    else if (n % 10 === 2) suffix = 'nd';
    else if (n % 10 === 3) suffix = 'rd';
  }
  return `${m[1]}${n}${suffix}`;
}

export function StoreHomePage() {
  const [data, setData] = useState<StoreBootstrapPayload | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const fetchStore = () => {
      apiFetch<StoreBootstrapPayload>('/api/store/bootstrap')
        .then((res) => {
          if (!active) return;
          setData(res);
          setError('');
        })
        .catch(() => {
          if (active) setError('Could not load store catalog. Please refresh.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    fetchStore();
    const onFocus = () => {
      if (document.visibilityState === 'visible') fetchStore();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  const productCountByClass = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of data?.products || []) {
      counts.set(p.classId, (counts.get(p.classId) || 0) + 1);
    }
    return counts;
  }, [data?.products]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const bundleProducts = useMemo(() => {
    return (data?.products || []).filter((p) => p.productType === 'BUNDLE');
  }, [data?.products]);

  const individualProducts = useMemo(() => {
    return (data?.products || []).filter((p) => p.productType !== 'BUNDLE');
  }, [data?.products]);

  const matchingProducts = useMemo(() => {
    if (!trimmedQuery) return individualProducts;
    return (data?.products || []).filter(
      (p) =>
        p.title.toLowerCase().includes(trimmedQuery) ||
        (p.subtitle || '').toLowerCase().includes(trimmedQuery) ||
        p.category.toLowerCase().includes(trimmedQuery) ||
        p.description.toLowerCase().includes(trimmedQuery) ||
        (p.includedProducts || []).some((inc) => inc.title.toLowerCase().includes(trimmedQuery))
    );
  }, [data?.products, individualProducts, trimmedQuery]);

  const sortedClasses = useMemo(() => {
    return [...(data?.classes || [])].sort((a, b) => a.sortOrder - b.sortOrder);
  }, [data?.classes]);

  return (
    <CustomerLayout
      announcement={data?.settings.announcementBanner}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
    >
      <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        {!trimmedQuery && (
          <>
            <div className="mb-5 sm:mb-7">
              <h1 className="font-display text-2xl font-semibold text-[#F5F3EE] sm:text-3xl">
                Choose Your Class
              </h1>
              <p className="mt-1 text-xs text-[#A19E95] sm:text-sm">
                Tap a class card to open its eBooks, notes, and study materials.
              </p>
            </div>

            {loading ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-32 animate-pulse rounded-2xl bg-[#121214]" />
                ))}
              </div>
            ) : error ? (
              <div className="border border-rose-500/40 bg-rose-950/20 p-6 text-center text-sm text-rose-300">
                {error}
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {sortedClasses.map((cls, idx) => {
                  const classNum = extractClassNumber(cls, idx);
                  const badge = classNum !== null ? String(classNum).padStart(2, '0') : '01';
                  const visual =
                    (classNum !== null ? CLASS_STYLE_BY_NUMBER[classNum] : undefined) ||
                    FALLBACK_STYLES[idx % FALLBACK_STYLES.length];
                  const WatermarkIcon = visual.Icon;
                  const count = productCountByClass.get(cls.id) || 0;
                  const hasBooks = count > 0;

                  return (
                    <Link
                      key={cls.id}
                      to={`/class/${cls.id}`}
                      className={`group relative flex min-h-[124px] items-center justify-between overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-r ${visual.gradient} px-5 py-5 text-white shadow-[0_8px_24px_-8px_rgba(0,0,0,0.65)] transition-all duration-200 hover:-translate-y-0.5 hover:border-white/30 hover:shadow-[0_14px_30px_-8px_rgba(0,0,0,0.75)] sm:min-h-[138px] sm:px-6`}
                    >
                      {/* Subtle line-art icon watermark matching reference */}
                      <WatermarkIcon
                        aria-hidden="true"
                        className="pointer-events-none absolute right-5 top-1/2 h-24 w-24 -translate-y-1/2 stroke-[1.1] text-white/15 transition-transform duration-300 group-hover:scale-105 sm:h-28 sm:w-28"
                      />

                      <div className="relative z-10 flex items-center gap-4">
                        <span className="font-sans text-3xl font-extrabold tracking-tight tabular-nums text-white sm:text-4xl">
                          {badge}
                        </span>
                        <div className="min-w-0">
                          <h2 className="text-lg leading-tight font-bold text-white sm:text-xl">
                            {formatOrdinalClassTitle(cls.name)}
                          </h2>
                          <p className="mt-1 text-xs font-medium text-white/85 sm:text-[13px]">
                            {hasBooks ? 'Notes & Resources' : 'Study Materials'}
                          </p>
                        </div>
                      </div>

                      <div className="relative z-10 ml-3 shrink-0">
                        {hasBooks ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/40 bg-black/20 px-3 py-1 text-[11px] font-semibold tracking-wide text-white backdrop-blur-[2px] transition-colors group-hover:bg-black/35">
                            <span>
                              {count} {count === 1 ? 'eBook' : 'eBooks'}
                            </span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-white/55 bg-white/10 px-3 py-1 text-[10px] font-semibold tracking-[0.08em] text-white uppercase backdrop-blur-[2px] sm:text-[11px]">
                            COMING SOON
                          </span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Combo & Bundle Packs Showcase */}
        {!loading && !error && !trimmedQuery && bundleProducts.length > 0 && (
          <div className="mt-12 border-t border-[#27272A] pt-8">
            <div className="mb-5 flex items-end justify-between gap-4">
              <div>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] text-[#E2C87B] uppercase">
                  <Package className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Value Sets</span>
                </p>
                <h2 className="mt-1 font-display text-xl font-semibold text-[#F5F3EE] sm:text-2xl">
                  Combo &amp; Bundle Packs
                </h2>
                <p className="mt-1 text-xs text-[#A19E95]">
                  Save more when you unlock multiple eBooks together in a single order.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 sm:gap-y-8 md:grid-cols-3 lg:grid-cols-4">
              {bundleProducts.map((bundle) => {
                const className =
                  data?.classes.find((c) => c.id === bundle.classId)?.name || 'Combo';
                const combined = bundle.combinedIndividualPriceInr ?? bundle.effectivePriceInr;
                const savings = bundle.savingsInr ?? 0;
                const discountPct = bundle.discountPercent ?? 0;
                const includedCount = bundle.includedProductIds?.length || 0;
                const includedOwnedAll =
                  includedCount > 0 &&
                  (bundle.includedProductIds || []).every((id) =>
                    data?.ownedProductIds.includes(id)
                  );

                return (
                  <Link
                    key={bundle.id}
                    to={`/product/${bundle.id}`}
                    className="group flex flex-col text-center transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <BookCover
                      title={bundle.title}
                      subtitle={bundle.subtitle}
                      category={formatBundleTypeLabel(bundle.bundleType)}
                      classNameLabel={className.toUpperCase()}
                      imageUrl={bundle.coverImageUrl}
                    />
                    <div className="mt-2.5 flex flex-1 flex-col items-center px-1 sm:mt-3">
                      <span className="text-[10px] font-semibold tracking-[0.14em] text-[#E2C87B] uppercase">
                        {formatBundleTypeLabel(bundle.bundleType)} · {includedCount} eBooks
                      </span>
                      <h3 className="mt-1 line-clamp-2 text-[13px] leading-snug font-medium text-[#F5F3EE] transition-colors group-hover:text-[#E2C87B] sm:text-sm">
                        {bundle.title}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-baseline justify-center gap-x-1.5 tabular-nums">
                        <span className="text-[13px] font-semibold text-emerald-400 sm:text-sm">
                          {formatInr(bundle.effectivePriceInr)}
                        </span>
                        {combined > bundle.effectivePriceInr && (
                          <span className="text-[11px] text-[#6B6861] line-through sm:text-xs">
                            {formatInr(combined)}
                          </span>
                        )}
                      </div>
                      {includedOwnedAll ? (
                        <span className="mt-1 text-[10px] font-semibold tracking-[0.14em] text-[#E2C87B] uppercase sm:text-[11px]">
                          IN LIBRARY
                        </span>
                      ) : savings > 0 ? (
                        <span className="mt-1 text-[10px] font-semibold tracking-[0.12em] text-emerald-400 uppercase sm:text-[11px]">
                          SAVE {formatInr(savings)}{discountPct > 0 ? ` (${discountPct}% OFF)` : ''}
                        </span>
                      ) : null}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Search Results OR Published Individual eBooks Grid */}
        {!loading && !error && (trimmedQuery || matchingProducts.length > 0) && (
          <div className={trimmedQuery ? '' : 'mt-12 border-t border-[#27272A] pt-8'}>
            <div className="mb-5 flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#F5F3EE] sm:text-2xl">
                  {trimmedQuery ? 'Search Results' : 'All Published eBooks'}
                </h2>
                {trimmedQuery && (
                  <p className="mt-1 text-xs text-[#A19E95]">
                    Showing {matchingProducts.length} result{matchingProducts.length === 1 ? '' : 's'} for{' '}
                    <strong className="text-[#F5F3EE]">“{searchQuery.trim()}”</strong>
                  </p>
                )}
              </div>
              {trimmedQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs font-medium text-[#E2C87B] hover:underline"
                >
                  Clear search
                </button>
              )}
            </div>

            {matchingProducts.length === 0 ? (
              <div className="border border-[#27272A] bg-[#121214] p-10 text-center">
                <p className="font-display text-lg text-[#F5F3EE]">No matching eBooks found</p>
                <p className="mt-1.5 text-xs text-[#A19E95]">
                  Try another search term or browse by class card.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 sm:gap-y-8 md:grid-cols-3 lg:grid-cols-4">
                {matchingProducts.map((product) => {
                  const isBundle = product.productType === 'BUNDLE';
                  const owned = isBundle
                    ? (product.includedProductIds || []).length > 0 &&
                      (product.includedProductIds || []).every((id) =>
                        data?.ownedProductIds.includes(id)
                      )
                    : data?.ownedProductIds.includes(product.id);
                  const className =
                    data?.classes.find((c) => c.id === product.classId)?.name || 'Academic';
                  const comparePrice = isBundle
                    ? (product.combinedIndividualPriceInr ?? product.priceInr)
                    : product.priceInr;
                  const isOnSale = isBundle
                    ? comparePrice > product.effectivePriceInr
                    : product.salePriceInr !== null && product.salePriceInr < product.priceInr;
                  return (
                    <Link
                      key={product.id}
                      to={`/product/${product.id}`}
                      className="group flex flex-col text-center transition-transform duration-200 hover:-translate-y-0.5"
                    >
                      <BookCover
                        title={product.title}
                        subtitle={product.subtitle}
                        category={isBundle ? formatBundleTypeLabel(product.bundleType) : product.category}
                        classNameLabel={className.toUpperCase()}
                        imageUrl={product.coverImageUrl}
                      />
                      <div className="mt-2.5 flex flex-1 flex-col items-center px-1 sm:mt-3">
                        {isBundle && (
                          <span className="text-[10px] font-semibold tracking-[0.14em] text-[#E2C87B] uppercase">
                            {formatBundleTypeLabel(product.bundleType)} · {product.includedProductIds?.length || 0} eBooks
                          </span>
                        )}
                        <h3 className="mt-0.5 line-clamp-3 text-[13px] leading-snug font-medium text-[#F5F3EE] transition-colors group-hover:text-[#E2C87B] sm:text-sm">
                          {product.title}
                        </h3>
                        <div className="mt-1.5 flex flex-wrap items-baseline justify-center gap-x-1.5 tabular-nums">
                          <span
                            className={`text-[13px] font-semibold sm:text-sm ${
                              isOnSale ? 'text-emerald-400' : 'text-[#E2C87B]'
                            }`}
                          >
                            {formatInr(product.effectivePriceInr)}
                          </span>
                          {isOnSale && (
                            <span className="text-[11px] text-[#6B6861] line-through sm:text-xs">
                              {formatInr(comparePrice)}
                            </span>
                          )}
                        </div>
                        {owned ? (
                          <span className="mt-1 text-[10px] font-semibold tracking-[0.14em] text-[#E2C87B] uppercase sm:text-[11px]">
                            IN LIBRARY
                          </span>
                        ) : isBundle && (product.savingsInr || 0) > 0 ? (
                          <span className="mt-1 text-[10px] font-semibold tracking-[0.12em] text-emerald-400 uppercase sm:text-[11px]">
                            SAVE {formatInr(product.savingsInr || 0)}
                          </span>
                        ) : isOnSale ? (
                          <span className="mt-1 text-[10px] font-semibold tracking-[0.14em] text-emerald-400 uppercase sm:text-[11px]">
                            ON SALE
                          </span>
                        ) : null}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Quiet Dark Publishing Note */}
      <section className="mt-8 border-t border-[#27272A] bg-[#121214]/50">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:px-6 md:grid-cols-3">
          <div>
            <p className="text-xs font-semibold text-[#E2C87B]">01. Digital PDF Editions</p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#A19E95]">
              Structured academic eBooks ready for crisp mobile, tablet, and desktop study.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-[#E2C87B]">02. Manual UPI Verification</p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#A19E95]">
              Pay using our verified PhonePe UPI QR code and submit your UTR. We never ask for your UPI PIN or OTP.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-[#E2C87B]">03. Instant Library Access</p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#A19E95]">
              Once verified by our team, your purchased eBook unlocks directly inside My Library.
            </p>
          </div>
        </div>
      </section>
    </CustomerLayout>
  );
}
