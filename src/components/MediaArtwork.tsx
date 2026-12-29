import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Film,
  Mic,
  Music,
  Newspaper,
  PlaySquare,
  Radio,
  Trophy,
  Tv,
  Video,
} from 'lucide-react';
import type { MediaCategory, MediaRegion } from '../shared/types.ts';

// Client-side memory cache so switching tabs displays verified artwork instantaneously without flicker
const loadedImageCache = new Set<string>();
const failedImageCache = new Set<string>();

export function clearArtworkCacheForTest(): void {
  loadedImageCache.clear();
  failedImageCache.clear();
}

interface MediaArtworkProps {
  title: string;
  category: MediaCategory;
  region: MediaRegion;
  providerName: string;
  country?: string;
  isLive?: boolean;
  className?: string;
}

const REGION_SURFACES: Record<MediaRegion, string> = {
  south_sudan: 'from-amber-950/90 via-stone-900 to-red-950/80',
  africa: 'from-emerald-950/90 via-slate-900 to-amber-950/70',
  arabic: 'from-slate-900 via-zinc-900 to-amber-950/80',
  europe: 'from-slate-900 via-indigo-950/70 to-zinc-900',
  asia: 'from-zinc-900 via-slate-900 to-rose-950/70',
  north_america: 'from-slate-900 via-sky-950/70 to-zinc-900',
  south_america: 'from-emerald-950/80 via-slate-900 to-amber-950/60',
  oceania: 'from-cyan-950/70 via-slate-900 to-indigo-950/60',
  international: 'from-neutral-900 via-slate-900 to-stone-900',
};

function CategoryGlyph({ category }: { category: MediaCategory }) {
  const cls = 'w-6 h-6 text-amber-400';
  switch (category) {
    case 'tv':
      return <Tv className={cls} />;
    case 'radio':
      return <Radio className={cls} />;
    case 'movie':
      return <Film className={cls} />;
    case 'series':
      return <Video className={cls} />;
    case 'music':
      return <Music className={cls} />;
    case 'podcast':
      return <Mic className={cls} />;
    case 'sports':
      return <Trophy className={cls} />;
    case 'event':
      return <Calendar className={cls} />;
    case 'news':
      return <Newspaper className={cls} />;
    case 'youtube_channel':
    case 'youtube_video':
      return <PlaySquare className="w-6 h-6 text-red-400" />;
  }
}

export const MediaArtwork: React.FC<MediaArtworkProps> = ({
  title,
  category,
  region,
  providerName,
  country,
  isLive,
  className = 'aspect-video',
}) => {
  const initials = (title || providerName)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      data-artwork-fallback="true"
      className={`relative overflow-hidden bg-gradient-to-br ${REGION_SURFACES[region]} flex flex-col justify-between p-4 select-none ${className}`}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 85% 18%, rgba(234,179,8,0.35), transparent 45%), radial-gradient(circle at 15% 85%, rgba(220,38,38,0.28), transparent 45%)',
        }}
      />
      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-black/45 border border-white/15">
          <CategoryGlyph category={category} />
        </span>
        {isLive && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold tracking-wider text-red-400 bg-black/60 px-2 py-0.5 rounded">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
            LIVE
          </span>
        )}
      </div>

      <div className="relative z-10 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-amber-300/90 truncate">
            {country ? `${country} · ${providerName}` : providerName}
          </p>
          <p className="text-sm font-display font-semibold text-white truncate">{title}</p>
        </div>
        <span className="text-lg font-display font-bold tracking-tight text-white/25 shrink-0">
          {initials}
        </span>
      </div>
    </div>
  );
};

interface UniverseThumbnailProps {
  src?: string;
  alt: string;
  title: string;
  category: MediaCategory;
  region: MediaRegion;
  providerName: string;
  country?: string;
  isLive?: boolean;
  lowDataMode?: boolean;
  priority?: boolean;
  className?: string;
}

export const UniverseThumbnail: React.FC<UniverseThumbnailProps> = ({
  src,
  alt,
  title,
  category,
  region,
  providerName,
  country,
  isLive,
  lowDataMode = false,
  priority = false,
  className = 'h-36 w-full',
}) => {
  const cleanSrc = (src || '').trim();
  const [retryCount, setRetryCount] = useState(0);
  const [loaded, setLoaded] = useState(() => (cleanSrc ? loadedImageCache.has(cleanSrc) : false));
  const [broken, setBroken] = useState(() => (cleanSrc ? failedImageCache.has(cleanSrc) : false));
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setRetryCount(0);
    setLoaded(cleanSrc ? loadedImageCache.has(cleanSrc) : false);
    setBroken(cleanSrc ? failedImageCache.has(cleanSrc) : false);
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [cleanSrc]);

  if (lowDataMode || !cleanSrc || broken) {
    return (
      <MediaArtwork
        title={title}
        category={category}
        region={region}
        providerName={providerName}
        country={country}
        isLive={isLive}
        className={className}
      />
    );
  }

  const isLogoCard = category === 'tv' || category === 'radio';
  const isPosterCard = category === 'movie' || category === 'series';
  const imgSrc =
    retryCount > 0
      ? cleanSrc.includes('?')
        ? `${cleanSrc}&oj_retry=${retryCount}`
        : `${cleanSrc}?oj_retry=${retryCount}`
      : cleanSrc;

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    if (e.currentTarget.naturalWidth <= 1 || e.currentTarget.naturalHeight <= 1) {
      failedImageCache.add(cleanSrc);
      setBroken(true);
      return;
    }
    loadedImageCache.add(cleanSrc);
    failedImageCache.delete(cleanSrc);
    setLoaded(true);
  };

  const handleError = () => {
    // Retry once safely for transient network hiccups before rendering branded fallback
    if (retryCount < 1 && !cleanSrc.startsWith('/assets/')) {
      retryTimerRef.current = window.setTimeout(() => {
        setRetryCount(1);
      }, 600);
      return;
    }
    failedImageCache.add(cleanSrc);
    setBroken(true);
  };

  return (
    <div
      className={`relative overflow-hidden ${
        isLogoCard
          ? 'bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex items-center justify-center p-4'
          : 'bg-slate-900'
      } ${className}`}
    >
      {/* Loading shimmer placeholder so cards are never empty black boxes */}
      {!loaded && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-gradient-to-br ${REGION_SURFACES[region]} animate-pulse flex items-center justify-center`}
        >
          <div className="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center">
            <CategoryGlyph category={category} />
          </div>
        </div>
      )}

      {/* Ambient blurred backdrop for movie/series posters so portrait covers fit without stretching or cropping */}
      {isPosterCard && loaded && (
        <img
          src={imgSrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-45 pointer-events-none"
        />
      )}

      <img
        key={`${cleanSrc}-${retryCount}`}
        src={imgSrc}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        referrerPolicy="no-referrer"
        onLoad={handleLoad}
        onError={handleError}
        className={`relative z-10 transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'} ${
          isLogoCard
            ? 'max-w-[82%] max-h-[72%] w-auto h-auto object-contain drop-shadow-md rounded'
            : isPosterCard
              ? 'w-full h-full object-contain'
              : 'w-full h-full object-cover'
        }`}
      />

      {isLive && (
        <span className="absolute top-2.5 end-2.5 z-20 inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold tracking-wider text-red-400 bg-black/75 px-2 py-0.5 rounded">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
          LIVE
        </span>
      )}

      {isLogoCard && country && (
        <span className="absolute bottom-2 start-2.5 z-20 max-w-[88%] truncate text-[10px] font-medium text-slate-200 bg-black/65 px-2 py-0.5 rounded">
          {country}
        </span>
      )}
    </div>
  );
};
