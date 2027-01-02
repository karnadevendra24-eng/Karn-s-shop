import { useEffect, useRef, useState } from 'react';
import { AlertCircle, BookOpen } from 'lucide-react';

interface BookCoverProps {
  title: string;
  subtitle?: string;
  category?: string;
  classNameLabel?: string;
  imageUrl?: string | null;
  compact?: boolean;
}

/**
 * Renders the exact uploaded book cover cleanly without dark scrims hiding artwork.
 * Falls back to explicit "Cover failed to load" (on load error) or "No cover uploaded"
 * (when empty) rather than silently showing a black placeholder.
 * Legacy bundled background art under /src/assets/images/ retains the editorial title overlay.
 */
export function BookCover({
  title,
  subtitle,
  category,
  classNameLabel,
  imageUrl,
  compact = false,
}: BookCoverProps) {
  const rawUrl = (imageUrl || '').trim();
  const isBundledEditorialBg = rawUrl.startsWith('/src/assets/images/');
  const baseUrl = import.meta.env.BASE_URL || '/';
  const normalizedUrl = isBundledEditorialBg
    ? `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}${rawUrl.slice(1)}`
    : rawUrl;
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadState, setLoadState] = useState<{ url: string; state: 'loaded' | 'error' } | null>(
    null
  );

  const status: 'loading' | 'loaded' | 'error' = !normalizedUrl
    ? 'error'
    : loadState?.url === normalizedUrl
      ? loadState.state
      : 'loading';

  useEffect(() => {
    if (!normalizedUrl) return;
    const img = imgRef.current;
    if (img && img.complete) {
      setLoadState({
        url: normalizedUrl,
        state: img.naturalWidth > 0 ? 'loaded' : 'error',
      });
    }
  }, [normalizedUrl]);

  if (!normalizedUrl) {
    return (
      <div
        role="img"
        aria-label={`${title} (no cover uploaded)`}
        className={`relative flex aspect-[3/4] w-full flex-col items-center justify-center overflow-hidden border border-[#27272A] bg-[#141416] text-center ${
          compact ? 'p-2' : 'p-4'
        }`}
      >
        <BookOpen
          className={`${compact ? 'h-5 w-5' : 'h-8 w-8'} shrink-0 stroke-[1.25] text-[#C9A44C]/60`}
          aria-hidden="true"
        />
        {!compact && (
          <>
            <p className="mt-2.5 text-[11px] font-medium text-[#A19E95]">No cover uploaded</p>
            <p className="mt-1 line-clamp-2 font-display text-sm font-semibold text-[#F5F3EE]">
              {title}
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="relative aspect-[3/4] w-full overflow-hidden border border-[#27272A] bg-[#121214]">
      {status === 'loading' && (
        <div
          aria-label="Loading cover image"
          className="pointer-events-none absolute inset-0 animate-pulse bg-[#18181B]"
        />
      )}

      {status === 'error' ? (
        <div
          role="img"
          aria-label={`${title} cover failed to load`}
          className={`flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#141416] text-center ${
            compact ? 'p-2' : 'p-4'
          }`}
        >
          <AlertCircle className={`${compact ? 'h-4 w-4' : 'h-7 w-7'} shrink-0 text-amber-400`} aria-hidden="true" />
          {!compact && (
            <>
              <p className="mt-2.5 text-xs font-medium text-amber-300">Cover failed to load</p>
              <p className="mt-1 line-clamp-2 font-display text-sm font-semibold text-[#F5F3EE]">
                {title}
              </p>
            </>
          )}
        </div>
      ) : (
        <img
          ref={imgRef}
          key={normalizedUrl}
          src={normalizedUrl}
          alt={title}
          referrerPolicy="no-referrer"
          decoding="async"
          onLoad={() => setLoadState({ url: normalizedUrl, state: 'loaded' })}
          onError={() => setLoadState({ url: normalizedUrl, state: 'error' })}
          className={`h-full w-full object-cover object-center transition-all duration-300 ease-out group-hover:scale-[1.02] ${
            status === 'loaded' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Preserve editorial title overlay ONLY for legacy bundled background images */}
      {isBundledEditorialBg && status === 'loaded' && (
        <>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/75 via-black/35 to-black/85" />
          <div className={`pointer-events-none absolute inset-0 flex flex-col justify-between ${compact ? 'p-4' : 'p-5'}`}>
            <div className="flex items-center justify-between gap-2 text-[10px] font-medium tracking-[0.09em] text-[#E2C87B]">
              <span className="shrink-0 whitespace-nowrap">{classNameLabel || 'KARN BROTHERS'}</span>
              {category && !compact && (
                <span className="truncate text-[#F5F3EE]/70">{category}</span>
              )}
            </div>

            <div className="space-y-2">
              <div className="h-px w-8 bg-[#C9A44C]/80" aria-hidden="true" />
              <p
                className={`font-display leading-tight font-semibold text-[#F5F3EE] text-balance ${
                  compact ? 'text-base' : 'text-xl sm:text-[22px]'
                }`}
              >
                {title}
              </p>
              {subtitle && !compact && (
                <p className="line-clamp-2 text-xs leading-relaxed text-[#D8D4C9]">
                  {subtitle}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#C9A44C]/30 pt-2 text-[10px] tracking-[0.16em] text-[#C9A44C]">
              <span>DIGITAL EDITION</span>
              <span className="text-[#F5F3EE]/60">PDF</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
