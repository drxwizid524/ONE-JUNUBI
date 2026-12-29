import { Calendar, Clock, ExternalLink, Film, Layers, Play, Tv, Users, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { LanguageCode, SeriesEpisode, UniverseItem } from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';
import { UniverseThumbnail } from './MediaArtwork.tsx';

interface CinemaDetailModalProps {
  item: UniverseItem | null;
  lang: LanguageCode;
  lowDataMode?: boolean;
  onClose: () => void;
  onPlayUniverseItem: (item: UniverseItem, nextEpisode?: UniverseItem | null) => Promise<void>;
  onSelectSimilar: (item: UniverseItem) => void;
}

export const CinemaDetailModal: React.FC<CinemaDetailModalProps> = ({
  item,
  lang,
  lowDataMode = false,
  onClose,
  onPlayUniverseItem,
  onSelectSimilar,
}) => {
  const [loading, setLoading] = useState(false);
  const [movieDetail, setMovieDetail] = useState<UniverseItem | null>(null);
  const [similarMovies, setSimilarMovies] = useState<UniverseItem[]>([]);
  const [episodes, setEpisodes] = useState<SeriesEpisode[]>([]);
  const [seasons, setSeasons] = useState<number[]>([]);
  const [activeSeason, setActiveSeason] = useState<number>(1);

  useEffect(() => {
    if (!item) return;
    let active = true;
    setLoading(true);
    setMovieDetail(item);
    setSimilarMovies([]);
    setEpisodes([]);
    setSeasons([]);

    if (item.domain === 'series') {
      apiRequest<{ series: UniverseItem; episodes: SeriesEpisode[]; seasons: number[] }>(
        `/api/universe/series/${encodeURIComponent(item.id)}/episodes`,
      )
        .then((res) => {
          if (!active) return;
          setMovieDetail(res.series);
          setEpisodes(res.episodes);
          setSeasons(res.seasons);
          if (res.seasons.length > 0) setActiveSeason(res.seasons[0]);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      apiRequest<{ movie: UniverseItem; similar: UniverseItem[] }>(
        `/api/universe/movies/${encodeURIComponent(item.id)}/detail`,
      )
        .then((res) => {
          if (!active) return;
          setMovieDetail(res.movie);
          setSimilarMovies(res.similar);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [item?.id, item?.domain]);

  if (!item) return null;

  const activeItem = movieDetail || item;
  const title = lang === 'ar' ? activeItem.titleAr || activeItem.title : activeItem.title;
  const summary = lang === 'ar' ? activeItem.summaryAr || activeItem.summary : activeItem.summary;
  const isSeries = activeItem.domain === 'series';
  const seasonEpisodes = episodes.filter((ep) => ep.seasonNumber === activeSeason);

  const formatLabel =
    activeItem.contentFormat === 'full_feature'
      ? lang === 'ar'
        ? 'فيلم كامل متاح'
        : 'Full Feature Film'
      : activeItem.contentFormat === 'trailer'
        ? lang === 'ar'
          ? 'إعلان ترويجي رسمي'
          : 'Official Trailer Only'
        : activeItem.contentFormat === 'clip'
          ? lang === 'ar'
            ? 'مقطع / معاينة'
            : 'Clip / Preview'
          : lang === 'ar'
            ? 'دليل تعريفي ومصدر رسمي'
            : 'Directory Metadata & Official Source';

  const toEpisodeItem = (ep: SeriesEpisode): UniverseItem => ({
    ...activeItem,
    id: `${activeItem.id}-s${ep.seasonNumber}e${ep.episodeNumber}`,
    title: `${activeItem.title} — S${ep.seasonNumber}E${ep.episodeNumber}: ${ep.title}`,
    titleAr: `${activeItem.titleAr || activeItem.title} — م${ep.seasonNumber} ح${ep.episodeNumber}: ${ep.title}`,
    summary: ep.summary || activeItem.summary,
    sourceUrl: ep.streamOrSourceUrl || activeItem.sourceUrl,
    playbackUrl: ep.playbackKind === 'mp4' || ep.playbackKind === 'hls' ? ep.streamOrSourceUrl : '',
    playbackKind: ep.playbackKind,
    isPlayable: ep.playbackKind === 'mp4' || ep.playbackKind === 'hls' || ep.playbackKind === 'youtube',
  });

  const handlePlayEpisode = async (ep: SeriesEpisode) => {
    const playableEps = episodes.filter(
      (e) => e.playbackKind === 'mp4' || e.playbackKind === 'hls' || e.playbackKind === 'youtube',
    );
    const currentIdx = playableEps.findIndex((e) => e.id === ep.id);
    const nextEp = currentIdx >= 0 && currentIdx + 1 < playableEps.length ? toEpisodeItem(playableEps[currentIdx + 1]) : null;
    await onPlayUniverseItem(toEpisodeItem(ep), nextEp);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 shadow-2xl">
        {/* Header Banner */}
        <div className="relative">
          <UniverseThumbnail
            src={activeItem.thumbnailUrl}
            alt={title}
            title={title}
            category={isSeries ? 'series' : 'movie'}
            region={activeItem.region}
            providerName={activeItem.sourceProvider}
            lowDataMode={lowDataMode}
            className="h-52 sm:h-64 w-full"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="absolute top-3 end-3 w-9 h-9 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-red-600 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="absolute bottom-3 start-3 flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-md bg-amber-500 text-slate-950 text-xs font-bold">
              {isSeries ? (lang === 'ar' ? 'مسلسل' : 'Series') : formatLabel}
            </span>
            {activeItem.releaseYear && (
              <span className="px-2.5 py-1 rounded-md bg-black/75 text-white text-xs font-mono">
                {activeItem.releaseYear}
              </span>
            )}
            {activeItem.ageRating && (
              <span className="px-2.5 py-1 rounded-md bg-black/75 text-slate-200 text-xs">
                {activeItem.ageRating}
              </span>
            )}
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* Title & Metadata */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 flex-1 min-w-[240px]">
              <h2 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white">{title}</h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span>{lang === 'ar' ? activeItem.countryAr : activeItem.country}</span>
                <span>·</span>
                <span>{activeItem.language}</span>
                <span>·</span>
                <span>{activeItem.sourceProvider}</span>
                {activeItem.subCategory && (
                  <>
                    <span>·</span>
                    <span className="font-semibold text-amber-600 dark:text-amber-400">{activeItem.subCategory}</span>
                  </>
                )}
              </div>

              {activeItem.genres && activeItem.genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {activeItem.genres.map((g) => (
                    <span
                      key={g}
                      className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed pt-1">{summary}</p>

              {activeItem.castOrDirector && (
                <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pt-1">
                  <Users className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span>
                    <strong>{lang === 'ar' ? 'الطاقم / المخرج:' : 'Cast / Creator:'}</strong> {activeItem.castOrDirector}
                  </span>
                </p>
              )}

              {activeItem.watchProviders.length > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <strong>{lang === 'ar' ? 'مصادر المشاهدة:' : 'Available via:'}</strong>{' '}
                  {activeItem.watchProviders.join(' · ')}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {activeItem.isPlayable && (
                <button
                  type="button"
                  onClick={() => onPlayUniverseItem(activeItem)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {activeItem.contentFormat === 'trailer'
                    ? lang === 'ar'
                      ? 'تشغيل الإعلان'
                      : 'Play Trailer'
                    : lang === 'ar'
                      ? 'تشغيل الآن'
                      : 'Play in Player'}
                </button>
              )}
              {activeItem.sourceUrl && (
                <a
                  href={activeItem.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-amber-500"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {lang === 'ar' ? 'المصدر الرسمي' : 'Open Official Source'}
                </a>
              )}
            </div>
          </div>

          {/* Series Seasons & Episodes Section */}
          {isSeries && (
            <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-500" />
                  {lang === 'ar' ? 'المواسم والحلقات' : 'Seasons & Episodes'}
                </h3>
                {seasons.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {seasons.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setActiveSeason(s)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                          activeSeason === s
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {lang === 'ar' ? `الموسم ${s}` : `Season ${s}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {loading ? (
                <p className="text-xs text-slate-500">{lang === 'ar' ? 'جارٍ تحميل الحلقات...' : 'Loading episodes...'}</p>
              ) : seasonEpisodes.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'لم يتم فهرسة حلقات مفصلة لهذا المسلسل بعد. يمكنك فتح المصدر الرسمي أعلاه أو إضافة الحلقات من لوحة المالك.'
                    : 'No detailed episode list is indexed for this title yet. Use the Official Source link above or add episodes via Owner Studio.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {seasonEpisodes.map((ep) => (
                    <div
                      key={ep.id}
                      className="p-3.5 bg-slate-50/50 dark:bg-slate-900/30 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                            S{String(ep.seasonNumber).padStart(2, '0')}E{String(ep.episodeNumber).padStart(2, '0')}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white">{ep.title}</span>
                          {ep.airDate && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                              <Calendar className="w-3 h-3" />
                              {ep.airDate}
                            </span>
                          )}
                          {ep.runtimeMinutes && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                              <Clock className="w-3 h-3" />
                              {ep.runtimeMinutes}m
                            </span>
                          )}
                        </div>
                        {ep.summary && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{ep.summary}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {ep.playbackKind === 'mp4' || ep.playbackKind === 'hls' ? (
                          <button
                            type="button"
                            onClick={() => handlePlayEpisode(ep)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            {lang === 'ar' ? 'تشغيل' : 'Play'}
                          </button>
                        ) : (
                          ep.streamOrSourceUrl && (
                            <a
                              href={ep.streamOrSourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                              <Tv className="w-3 h-3" />
                              {lang === 'ar' ? 'تفاصيل / مصدر' : 'Official Link'}
                            </a>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Similar Movies */}
          {!isSeries && similarMovies.length > 0 && (
            <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Film className="w-4 h-4 text-amber-500" />
                {lang === 'ar' ? 'أفلام مشابهة' : 'Similar Titles'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {similarMovies.map((sim) => (
                  <button
                    key={sim.id}
                    type="button"
                    onClick={() => onSelectSimilar(sim)}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-start hover:border-amber-500 transition-colors space-y-1"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-1">
                      {lang === 'ar' ? sim.titleAr || sim.title : sim.title}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {sim.country} · {sim.contentFormat === 'full_feature' ? 'Full Film' : sim.contentFormat === 'trailer' ? 'Trailer' : 'Directory'}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
