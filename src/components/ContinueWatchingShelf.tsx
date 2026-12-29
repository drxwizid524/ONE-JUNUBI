import React from 'react';
import { Play, X } from 'lucide-react';
import { categoryLabel } from '../i18n/translations.ts';
import type { ContinueWatchingItem, LanguageCode } from '../shared/types.ts';
import { formatResumeTime } from '../utils/continueWatching.ts';
import { UniverseThumbnail } from './MediaArtwork.tsx';

interface ContinueWatchingShelfProps {
  items: ContinueWatchingItem[];
  lang: LanguageCode;
  lowDataMode?: boolean;
  onResume: (item: ContinueWatchingItem) => void;
  onRemove: (mediaId: string) => void;
}

export const ContinueWatchingShelf: React.FC<ContinueWatchingShelfProps> = ({
  items,
  lang,
  lowDataMode = false,
  onResume,
  onRemove,
}) => {
  if (items.length === 0) return null;

  return (
    <section
      data-testid="continue-watching-shelf"
      className="space-y-3.5"
      aria-label={lang === 'ar' ? 'متابعة المشاهدة' : 'Continue Watching'}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Play className="w-4 h-4 text-amber-500 fill-current" />
          <span>{lang === 'ar' ? 'متابعة المشاهدة' : 'Continue Watching'}</span>
          <span className="text-xs font-mono font-normal text-slate-500 dark:text-slate-400">
            ({items.length})
          </span>
        </h2>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {items.map((item) => {
          const title = lang === 'ar' ? item.titleAr || item.title : item.title;
          const country = lang === 'ar' ? item.countryAr || item.country : item.country;
          const resumeLabel = formatResumeTime(item.progressSeconds);
          const durationLabel = item.durationSeconds > 0 ? formatResumeTime(item.durationSeconds) : '';
          const barWidth = Math.max(4, Math.min(100, item.percent || 5));

          return (
            <article
              key={item.mediaId}
              data-testid={`continue-item-${item.mediaId}`}
              className="group relative rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] overflow-hidden flex flex-col justify-between hover:border-amber-500/60 transition-colors"
            >
              <button
                type="button"
                onClick={() => onResume(item)}
                className="relative w-full text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <UniverseThumbnail
                  src={item.thumbnailUrl}
                  alt={title}
                  title={title}
                  category={item.category}
                  region={item.region}
                  providerName={item.providerName}
                  country={country}
                  isLive={false}
                  lowDataMode={lowDataMode}
                  priority={true}
                  className="aspect-video w-full"
                />
                <span className="absolute bottom-2.5 end-2.5 z-20 rounded bg-black/80 px-2 py-0.5 text-[10px] font-mono font-semibold text-amber-300 tabular-nums">
                  {durationLabel ? `${resumeLabel} / ${durationLabel}` : resumeLabel}
                </span>
                {/* Progress bar directly along the poster bottom edge */}
                <div className="absolute inset-x-0 bottom-0 z-20 h-1 bg-slate-900/80">
                  <div
                    className="h-full bg-amber-500 transition-all"
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
              </button>

              <button
                type="button"
                data-testid={`continue-remove-${item.mediaId}`}
                onClick={() => onRemove(item.mediaId)}
                aria-label={`${lang === 'ar' ? 'إزالة من متابعة المشاهدة' : 'Remove from Continue Watching'}: ${title}`}
                title={lang === 'ar' ? 'إزالة من متابعة المشاهدة' : 'Remove from Continue Watching'}
                className="absolute top-2 end-2 z-30 w-7 h-7 rounded-full bg-black/75 text-slate-200 hover:bg-red-600 hover:text-white flex items-center justify-center transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>

              <div className="p-3.5 flex flex-col gap-2.5">
                <div className="min-w-0">
                  <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                    {title}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {categoryLabel(lang, item.category)} · {country}
                    {item.percent > 0 ? ` · ${item.percent}%` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`continue-resume-${item.mediaId}`}
                  onClick={() => onResume(item)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold py-2 px-3 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {lang === 'ar'
                      ? `متابعة المشاهدة (${resumeLabel})`
                      : `Continue Watching (${resumeLabel})`}
                  </span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
