import React from 'react';
import { Bookmark, ExternalLink, Heart, Lock, Play } from 'lucide-react';
import { categoryLabel, regionLabel } from '../i18n/translations.ts';
import type { LanguageCode, MediaItem } from '../shared/types.ts';
import { UniverseThumbnail } from './MediaArtwork.tsx';

interface MediaCardProps {
  item: MediaItem;
  lang: LanguageCode;
  isFavorite: boolean;
  isSaved: boolean;
  isPlaying: boolean;
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (id: string) => void;
  onToggleSave: (id: string) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({
  item,
  lang,
  isFavorite,
  isSaved,
  isPlaying,
  onPlay,
  onToggleFavorite,
  onToggleSave,
}) => {
  const title = lang === 'ar' ? item.titleAr || item.title : item.title;
  const country = lang === 'ar' ? item.countryAr || item.country : item.country;
  const description = lang === 'ar' ? item.descriptionAr || item.description : item.description;
  const isTrailer =
    item.contentFormat === 'trailer' ||
    (item.category === 'movie' && /itunes top movies/i.test(item.providerName || ''));
  const badgeLabel = isTrailer
    ? lang === 'ar'
      ? 'إعلان فيلم'
      : 'TRAILER PREVIEW'
    : item.permissionStatus;

  return (
    <article
      className={`group flex flex-col rounded-xl border transition-colors overflow-hidden bg-white dark:bg-[#13151C] ${
        isPlaying
          ? 'border-amber-500 ring-1 ring-amber-500/40'
          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      <button
        type="button"
        onClick={() => onPlay(item)}
        aria-label={`${lang === 'ar' ? 'تشغيل' : 'Play'} ${title}`}
        className="relative w-full text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
      >
        <div className="relative">
          <UniverseThumbnail
            src={item.thumbnailUrl}
            alt={title}
            title={title}
            category={item.category}
            region={item.region}
            providerName={item.providerName}
            country={country}
            isLive={item.isLive}
            className="aspect-video w-full"
          />
          {!item.isLive && isTrailer && (
            <span className="absolute top-3 end-3 z-20 inline-flex items-center text-[10px] font-mono font-semibold tracking-wider text-amber-300 bg-black/75 border border-amber-400/40 px-2 py-0.5 rounded">
              {lang === 'ar' ? 'إعلان' : 'TRAILER'}
            </span>
          )}
        </div>
        <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
          <span className="opacity-0 group-hover:opacity-100 transition-opacity w-11 h-11 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center shadow-lg">
            {item.playbackKind === 'external' ? (
              <ExternalLink className="w-5 h-5" />
            ) : (
              <Play className="w-5 h-5 fill-current ms-0.5" />
            )}
          </span>
        </span>
      </button>

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div>
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
              {title}
            </h3>
            {item.isVip && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                <Lock className="w-3 h-3" />
                VIP
              </span>
            )}
          </div>

          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5">
            <span>{categoryLabel(lang, item.category)}</span>
            <span aria-hidden="true">·</span>
            <span>{country}</span>
            <span aria-hidden="true">·</span>
            <span>{regionLabel(lang, item.region)}</span>
            {badgeLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono text-[10px] uppercase tracking-wide ${
                    isTrailer ? 'text-amber-500 dark:text-amber-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {badgeLabel}
                </span>
              </>
            )}
          </p>

          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 line-clamp-2">
            {description}
          </p>
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onPlay(item)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:text-amber-500 whitespace-nowrap py-1.5 px-2.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/15 transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {item.playbackKind === 'external'
              ? lang === 'ar'
                ? 'المصدر الرسمي'
                : 'Official Portal'
              : isTrailer
                ? lang === 'ar'
                  ? 'مشاهدة الإعلان'
                  : 'Play Trailer'
                : lang === 'ar'
                  ? 'تشغيل'
                  : 'Play'}
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleFavorite(item.id)}
              aria-label={`${isFavorite ? 'Remove favorite' : 'Favorite'} ${title}`}
              className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                isFavorite
                  ? 'text-red-500 bg-red-500/10'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onToggleSave(item.id)}
              aria-label={`${isSaved ? 'Remove saved' : 'Save'} ${title}`}
              className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                isSaved
                  ? 'text-amber-500 bg-amber-500/10'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
