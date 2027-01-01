import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { CustomerLayout } from '../components/Layout';
import { BookCover } from '../components/BookCover';
import { apiFetch } from '../lib/api';
import { Link, useRouter } from '../lib/router';
import { formatInr } from '../shared/pricing';
import type { StoreBootstrapPayload } from './StoreHomePage';

export function ClassCatalogPage({ classId }: { classId: string }) {
  const { navigate } = useRouter();
  const [data, setData] = useState<StoreBootstrapPayload | null>(null);
  const [subjectId, setSubjectId] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const fetchCatalog = () => {
      apiFetch<StoreBootstrapPayload>('/api/store/bootstrap')
        .then((res) => {
          if (active) setData(res);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    fetchCatalog();
    const onFocus = () => {
      if (document.visibilityState === 'visible') fetchCatalog();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  useEffect(() => {
    setSubjectId('ALL');
  }, [classId]);

  const currentClass = data?.classes.find((c) => c.id === classId || c.slug === classId);
  const subjects = (data?.subjects || []).filter((s) => currentClass && s.classId === currentClass.id);

  const filtered = (data?.products || []).filter((p) => {
    if (currentClass && p.classId !== currentClass.id) return false;
    if (subjectId !== 'ALL' && p.subjectId !== subjectId) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        (p.subtitle || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <CustomerLayout searchQuery={query} onSearchChange={setQuery}>
      <div className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-6">
        <Link
          to="/"
          className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-[#A19E95] transition-colors hover:text-[#E2C87B]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>All Classes</span>
        </Link>

        {/* Full-width Class Dropdown + optional Subject filter */}
        <div className={`grid gap-3 ${subjects.length > 0 ? 'sm:grid-cols-2' : ''}`}>
          <div className="relative">
            <label htmlFor="class-filter-select" className="sr-only">
              Select class
            </label>
            <select
              id="class-filter-select"
              value={currentClass?.id || 'ALL'}
              onChange={(e) => {
                if (e.target.value === 'ALL') {
                  navigate('/');
                } else {
                  navigate(`/class/${e.target.value}`);
                }
              }}
              className="min-h-[48px] w-full appearance-none border border-[#27272A] bg-[#121214] px-4 pr-11 text-sm font-medium text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
            >
              <option value="ALL">All Products</option>
              {(data?.classes || []).map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-[#A19E95]"
              aria-hidden="true"
            />
          </div>

          {subjects.length > 0 && (
            <div className="relative">
              <label htmlFor="subject-filter" className="sr-only">
                Filter by subject
              </label>
              <select
                id="subject-filter"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="min-h-[48px] w-full appearance-none border border-[#27272A] bg-[#121214] px-4 pr-11 text-sm text-[#F5F3EE] focus:border-[#C9A44C] focus:outline-none"
              >
                <option value="ALL">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-[#A19E95]"
                aria-hidden="true"
              />
            </div>
          )}
        </div>

        {loading ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:mt-6 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="aspect-[3/4] animate-pulse bg-[#121214]" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-6 border border-[#27272A] bg-[#121214] p-12 text-center">
            <p className="font-display text-xl text-[#F5F3EE]">No published eBooks found</p>
            <p className="mt-2 text-sm text-[#A19E95]">
              Try selecting another class or clearing your search filter.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 sm:mt-6 sm:gap-x-5 sm:gap-y-8 md:grid-cols-3 lg:grid-cols-4">
            {filtered.map((product) => {
              const owned = data?.ownedProductIds.includes(product.id);
              const isOnSale =
                product.salePriceInr !== null && product.salePriceInr < product.priceInr;
              return (
                <Link
                  key={product.id}
                  to={`/product/${product.id}`}
                  className="group flex flex-col text-center transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <BookCover
                    title={product.title}
                    subtitle={product.subtitle}
                    category={product.category}
                    classNameLabel={(currentClass?.name || '').toUpperCase()}
                    imageUrl={product.coverImageUrl}
                  />
                  <div className="mt-2.5 flex flex-1 flex-col items-center px-1 sm:mt-3">
                    <h2 className="line-clamp-3 text-[13px] leading-snug font-medium text-[#F5F3EE] transition-colors group-hover:text-[#E2C87B] sm:text-sm">
                      {product.title}
                    </h2>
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
                          {formatInr(product.priceInr)}
                        </span>
                      )}
                    </div>
                    {owned ? (
                      <span className="mt-1 text-[10px] font-semibold tracking-[0.14em] text-[#E2C87B] uppercase sm:text-[11px]">
                        IN LIBRARY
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
    </CustomerLayout>
  );
}
