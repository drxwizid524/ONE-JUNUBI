import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flame,
  Globe2,
  Play,
  RotateCcw,
  Search,
  UserCheck,
  Users,
  Info,
  Mic2,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { regionLabel, t } from '../i18n/translations.ts';
import { buildUnifiedSearchResults } from '../shared/searchAndMedia.ts';
import type {
  ArtistProfile,
  CommunityPage,
  LanguageCode,
  MediaItem,
  MediaRegion,
  PaginatedUniverseResponse,
  PublicCreator,
  SearchResultsBundle,
  UniverseItem,
} from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';
import { CinemaDetailModal } from './CinemaDetailModal.tsx';
import { UniverseThumbnail } from './MediaArtwork.tsx';
import { MediaCard } from './MediaCard.tsx';

interface SearchDiscoveryViewProps {
  lang: LanguageCode;
  initialQuery: string;
  lowDataMode?: boolean;
  mediaItems: MediaItem[];
  creators: PublicCreator[];
  communityPages: CommunityPage[];
  favoriteIds: string[];
  savedMediaIds: string[];
  activeMediaId: string | null;
  onPlayMedia: (item: MediaItem) => void;
  onPlayUniverseItem: (item: UniverseItem) => Promise<void>;
  onToggleFavorite: (id: string) => void;
  onToggleSaveMedia: (id: string) => void;
  onJumpToCountry: (region: MediaRegion, country: string) => void;
  onJumpToCommunity: () => void;
  onJumpToArtists?: () => void;
}

interface ExtendedSearchBundle extends SearchResultsBundle {
  suggestions?: string[];
  availableLanguages?: string[];
  universeTotal?: number;
  universeItems?: UniverseItem[];
  matchedArtists?: ArtistProfile[];
}

const DEFAULT_SUGGESTIONS = ['South Sudan', 'Nigeria', 'Football', 'Al Jazeera', 'Open Cinema', 'Afrobeats'];

const DOMAIN_FILTERS = [
  { value: 'all', en: 'All', ar: 'الكل' },
  { value: 'tv', en: 'TV', ar: 'التلفزيون' },
  { value: 'radio', en: 'Radio', ar: 'الإذاعة' },
  { value: 'movie', en: 'Movies', ar: 'الأفلام' },
  { value: 'series', en: 'Series', ar: 'المسلسلات' },
  { value: 'kids', en: 'Kids', ar: 'الأطفال' },
  { value: 'comedy', en: 'Comedy', ar: 'الكوميديا' },
  { value: 'music', en: 'Music & Podcasts', ar: 'الموسيقى' },
  { value: 'artist', en: 'Artists', ar: 'الفنانون' },
  { value: 'football', en: 'Football', ar: 'كرة القدم' },
  { value: 'sports', en: 'Sports', ar: 'الرياضة' },
  { value: 'news', en: 'News', ar: 'الأخبار' },
  { value: 'tech', en: 'Tech', ar: 'التقنية' },
  { value: 'business', en: 'Business', ar: 'الأعمال' },
  { value: 'event', en: 'Events', ar: 'الفعاليات' },
  { value: 'youtube', en: 'YouTube', ar: 'يوتيوب' },
  { value: 'smart_tv', en: 'Smart TV Services', ar: 'خدمات التلفاز الذكي' },
  { value: 'video', en: 'Video', ar: 'الفيديو' },
];

export const SearchDiscoveryView: React.FC<SearchDiscoveryViewProps> = ({
  lang,
  initialQuery,
  lowDataMode = false,
  mediaItems,
  creators,
  communityPages,
  favoriteIds,
  savedMediaIds,
  activeMediaId,
  onPlayMedia,
  onPlayUniverseItem,
  onToggleFavorite,
  onToggleSaveMedia,
  onJumpToCountry,
  onJumpToCommunity,
  onJumpToArtists,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [bundle, setBundle] = useState<ExtendedSearchBundle>(() =>
    buildUnifiedSearchResults({ query: initialQuery, mediaItems, creators, communityPages }),
  );
  const [loading, setLoading] = useState(false);

  // Worldwide Universe faceted index state
  const [domainFilter, setDomainFilter] = useState('all');
  const [contentFormatFilter, setContentFormatFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState<MediaRegion | 'all'>('all');
  const [countryFilter, setCountryFilter] = useState('');
  const [languageFilter, setLanguageFilter] = useState('all');
  const [playbackKindFilter, setPlaybackKindFilter] = useState('all');
  const [playableOnly, setPlayableOnly] = useState(false);
  const [liveOnly, setLiveOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'trending' | 'title'>('recent');
  const [page, setPage] = useState(1);
  const [universeData, setUniverseData] = useState<PaginatedUniverseResponse | null>(null);
  const [universeLoading, setUniverseLoading] = useState(false);
  const [selectedCinemaItem, setSelectedCinemaItem] = useState<UniverseItem | null>(null);

  const clearAllFilters = () => {
    setQuery('');
    setDomainFilter('all');
    setContentFormatFilter('all');
    setRegionFilter('all');
    setCountryFilter('');
    setLanguageFilter('all');
    setPlaybackKindFilter('all');
    setPlayableOnly(false);
    setLiveOnly(false);
    setPage(1);
  };

  useEffect(() => {
    setQuery(initialQuery);
    setPage(1);
  }, [initialQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (domainFilter !== 'all') params.set('domain', domainFilter);
      if (domainFilter === 'kids') params.set('kidsOnly', 'true');
      if (domainFilter === 'comedy') params.set('comedyOnly', 'true');
      if (domainFilter === 'youtube') params.set('youtubeOnly', 'true');
      if (domainFilter === 'smart_tv') params.set('smartTvOnly', 'true');
      if (domainFilter === 'movie' && contentFormatFilter !== 'all') {
        params.set('contentFormat', contentFormatFilter);
      }
      if (regionFilter !== 'all') params.set('region', regionFilter);
      if (countryFilter) params.set('country', countryFilter);
      if (languageFilter !== 'all') params.set('language', languageFilter);
      if (playbackKindFilter !== 'all') params.set('playbackKind', playbackKindFilter);
      apiRequest<ExtendedSearchBundle>(`/api/search?${params.toString()}`)
        .then((res) => setBundle(res))
        .catch(() => {
          setBundle(buildUnifiedSearchResults({ query, mediaItems, creators, communityPages }));
        })
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [
    query,
    domainFilter,
    contentFormatFilter,
    mediaItems,
    creators,
    communityPages,
    regionFilter,
    countryFilter,
    languageFilter,
    playbackKindFilter,
  ]);

  useEffect(() => {
    if (domainFilter === 'artist') {
      setUniverseData({
        items: [],
        total: 0,
        page: 1,
        limit: 12,
        totalPages: 1,
        availableCountries: [],
        availableLanguages: [],
        availableProviders: [],
      });
      setUniverseLoading(false);
      return;
    }

    let active = true;
    const timer = setTimeout(() => {
      setUniverseLoading(true);
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (domainFilter === 'kids') {
        params.set('kidsOnly', 'true');
      } else if (domainFilter === 'comedy') {
        params.set('comedyOnly', 'true');
      } else if (domainFilter === 'youtube') {
        params.set('youtubeOnly', 'true');
      } else if (domainFilter === 'smart_tv') {
        params.set('smartTvOnly', 'true');
      } else if (domainFilter === 'music') {
        params.set('domains', 'music,podcast');
      } else if (domainFilter !== 'all') {
        params.set('domain', domainFilter);
      }
      if (domainFilter === 'movie' && contentFormatFilter !== 'all') {
        params.set('contentFormat', contentFormatFilter);
      }
      if (regionFilter !== 'all') params.set('region', regionFilter);
      if (countryFilter) params.set('country', countryFilter);
      if (languageFilter !== 'all') params.set('language', languageFilter);
      if (playbackKindFilter !== 'all') params.set('playbackKind', playbackKindFilter);
      if (playableOnly) params.set('playableOnly', 'true');
      if (liveOnly) params.set('liveOnly', 'true');
      params.set('sort', sortBy);
      params.set('page', String(page));
      params.set('limit', lowDataMode ? '6' : '12');

      apiRequest<PaginatedUniverseResponse>(`/api/universe/items?${params.toString()}`)
        .then((res) => {
          if (active) setUniverseData(res);
        })
        .catch(() => {
          if (active) setUniverseData(null);
        })
        .finally(() => {
          if (active) setUniverseLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    query,
    domainFilter,
    contentFormatFilter,
    regionFilter,
    countryFilter,
    languageFilter,
    playbackKindFilter,
    playableOnly,
    liveOnly,
    sortBy,
    page,
    lowDataMode,
  ]);

  // Strict domain-scoped section filtering so e.g. Radio tab NEVER shows Television Channels or Movies
  const allMediaSections: { key: string; title: string; items: MediaItem[] }[] = [
    { key: 'tv', title: lang === 'ar' ? 'قنوات التلفزيون' : 'Television Channels', items: bundle.tvChannels },
    { key: 'radio', title: lang === 'ar' ? 'المحطات الإذاعية' : 'Radio Stations', items: bundle.radioStations },
    { key: 'movie', title: lang === 'ar' ? 'الأفلام' : 'Movies', items: bundle.movies },
    { key: 'series', title: lang === 'ar' ? 'المسلسلات' : 'Series', items: bundle.series },
    { key: 'music', title: lang === 'ar' ? 'الموسيقى' : 'Music', items: bundle.music },
    { key: 'video', title: lang === 'ar' ? 'قنوات يوتيوب' : 'YouTube Channels', items: bundle.youtubeChannels },
    { key: 'video', title: lang === 'ar' ? 'فيديوهات يوتيوب' : 'YouTube Videos', items: bundle.youtubeVideos },
    { key: 'music', title: lang === 'ar' ? 'البودكاست' : 'Podcasts', items: bundle.podcasts },
    { key: 'sports', title: lang === 'ar' ? 'الرياضة' : 'Sports', items: bundle.sports },
    { key: 'event', title: lang === 'ar' ? 'الأحداث المباشرة' : 'Live Events', items: bundle.liveEvents },
    { key: 'news', title: lang === 'ar' ? 'الأخبار' : 'News', items: bundle.news },
  ];
  const mediaSections = allMediaSections.filter((sec) => {
    if (domainFilter === 'all' || domainFilter === 'comedy' || domainFilter === 'smart_tv') return true;
    if (domainFilter === 'football') return sec.key === 'sports';
    if (domainFilter === 'youtube') return sec.key === 'video';
    return sec.key === domainFilter;
  });

  const totalCombined = bundle.totalCount + (universeData?.total ?? bundle.universeTotal ?? 0);
  const availableLanguages = Array.from(
    new Set([...(universeData?.availableLanguages || []), ...(bundle.availableLanguages || [])].filter(Boolean)),
  ).sort();
  const suggestionChips = Array.from(
    new Set([...(bundle.suggestions || []), ...DEFAULT_SUGGESTIONS]),
  ).slice(0, 6);
  const hasActiveFilter =
    Boolean(query.trim()) ||
    domainFilter !== 'all' ||
    regionFilter !== 'all' ||
    Boolean(countryFilter) ||
    languageFilter !== 'all' ||
    playbackKindFilter !== 'all' ||
    playableOnly ||
    liveOnly;

  return (
    <div className="space-y-8">
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div>
          <label
            htmlFor="unified-search-input"
            className="block text-sm font-display font-semibold text-slate-900 dark:text-white mb-2"
          >
            {lang === 'ar'
              ? 'محرك البحث الموحد عبر ون جنوبي والعالم'
              : 'Universal Discovery Search Engine across ONE JUNUBI'}
          </label>
          <div className="relative flex items-center">
            <Search className="w-5 h-5 text-slate-400 absolute start-3.5 pointer-events-none" />
            <input
              id="unified-search-input"
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder={t(lang, 'searchPlaceholder')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 ps-11 pe-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {loading
              ? t(lang, 'loading')
              : lang === 'ar'
                ? `${totalCombined} نتيجة متصلة عبر الدليل العالمي والقنوات والرياضة والأخبار والتقنية`
                : `${totalCombined} verified results across TV, Radio, Countries, Cinema, Music, Football, Sports, News, Tech, Business, Creators & Pages`}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? 'اقتراحات سريعة:' : 'Suggestions:'}
            </span>
            {suggestionChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setQuery(chip);
                  setPage(1);
                }}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-amber-500 transition-colors"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        {/* Strict Separated Category Tabs */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5">
          {DOMAIN_FILTERS.map((df) => (
            <button
              key={df.value}
              type="button"
              onClick={() => {
                setDomainFilter(df.value);
                setContentFormatFilter('all');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                domainFilter === df.value
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-amber-500/60'
              }`}
            >
              {lang === 'ar' ? df.ar : df.en}
            </button>
          ))}
        </div>

        {/* Faceted Universe Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {domainFilter === 'movie' && (
            <select
              aria-label={lang === 'ar' ? 'صيغة الفيلم' : 'Movie format'}
              value={contentFormatFilter}
              onChange={(e) => {
                setContentFormatFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="all">{lang === 'ar' ? 'كل الأفلام والعروض' : 'All Movies & Trailers'}</option>
              <option value="full_feature">{lang === 'ar' ? 'أفلام كاملة فقط' : 'Full Feature Films Only'}</option>
              <option value="trailer">{lang === 'ar' ? 'الإعلانات الترويجية' : 'Trailers Only'}</option>
              <option value="directory_only">{lang === 'ar' ? 'الدليل التعريفي' : 'Metadata Directory Only'}</option>
            </select>
          )}

          <select
            aria-label={lang === 'ar' ? 'المنطقة' : 'Region filter'}
            value={regionFilter}
            onChange={(e) => {
              setRegionFilter(e.target.value as MediaRegion | 'all');
              setCountryFilter('');
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            {(
              [
                'all',
                'south_sudan',
                'africa',
                'arabic',
                'europe',
                'asia',
                'north_america',
                'south_america',
                'oceania',
                'international',
              ] as const
            ).map((r) => (
              <option key={r} value={r}>
                {regionLabel(lang, r)}
              </option>
            ))}
          </select>

          {universeData && universeData.availableCountries.length > 0 && (
            <select
              aria-label={lang === 'ar' ? 'الدولة' : 'Country filter'}
              value={countryFilter}
              onChange={(e) => {
                setCountryFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
            >
              <option value="">{lang === 'ar' ? 'كل الدول' : 'All Countries'}</option>
              {universeData.availableCountries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label={lang === 'ar' ? 'اللغة' : 'Language filter'}
            value={languageFilter}
            onChange={(e) => {
              setLanguageFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="all">{lang === 'ar' ? 'كل اللغات' : 'All Languages'}</option>
            {availableLanguages.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <select
            aria-label={lang === 'ar' ? 'نوع التشغيل' : 'Playback type filter'}
            value={playbackKindFilter}
            onChange={(e) => {
              setPlaybackKindFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="all">{lang === 'ar' ? 'كل صيغ التشغيل' : 'All Media Types'}</option>
            <option value="hls">{lang === 'ar' ? 'بث مباشر (HLS)' : 'Live HLS Stream'}</option>
            <option value="audio">{lang === 'ar' ? 'بث صوتي / إذاعة' : 'Radio / Audio Stream'}</option>
            <option value="mp4">{lang === 'ar' ? 'فيديو MP4' : 'MP4 Video'}</option>
            <option value="youtube">{lang === 'ar' ? 'يوتيوب الرسمي' : 'Official YouTube'}</option>
            <option value="external">{lang === 'ar' ? 'مصدر خارجي' : 'Official External'}</option>
          </select>

          <select
            aria-label={lang === 'ar' ? 'الترتيب' : 'Sort results'}
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as 'recent' | 'trending' | 'title');
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="recent">{lang === 'ar' ? 'الأحدث' : 'Most Recent'}</option>
            <option value="trending">{lang === 'ar' ? 'الأكثر رواجاً' : 'Trending'}</option>
            <option value="title">{lang === 'ar' ? 'أبجدياً' : 'Title A–Z'}</option>
          </select>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={playableOnly}
              onChange={(e) => {
                setPlayableOnly(e.target.checked);
                setPage(1);
              }}
              className="accent-amber-500"
            />
            {lang === 'ar' ? 'قابل للتشغيل مباشرة' : 'Playable Only'}
          </label>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={liveOnly}
              onChange={(e) => {
                setLiveOnly(e.target.checked);
                setPage(1);
              }}
              className="accent-amber-500"
            />
            {lang === 'ar' ? 'بث مباشر فقط' : 'Live Only'}
          </label>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
            >
              <RotateCcw className="w-3 h-3" />
              {lang === 'ar' ? 'مسح الفلاتر' : 'Clear all filters'}
            </button>
          )}
        </div>
      </div>

      {/* Worldwide Universe Paginated Index Results */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Globe2 className="w-5 h-5 text-amber-500" />
              {lang === 'ar' ? 'نتائج الدليل العالمي المتصل' : 'Connected Worldwide Index'}
              {universeData && (
                <span className="text-sm font-normal text-slate-500 tabular-nums">({universeData.total})</span>
              )}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'مصادر خارجية معتمدة ومفهرسة تلقائياً مع نسب كل عنصر لمصدره الرسمي.'
                : 'Continuously indexed external sources with explicit publisher attribution and official links.'}
            </p>
          </div>

          {universeData && universeData.totalPages > 1 && (
            <div className="flex items-center gap-2 text-xs tabular-nums">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-slate-600 dark:text-slate-300">
                {page} / {universeData.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= universeData.totalPages}
                onClick={() => setPage((p) => Math.min(universeData.totalPages, p + 1))}
                aria-label="Next page"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {universeLoading ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-6 text-center text-xs text-slate-500">
            {t(lang, 'loading')}
          </div>
        ) : !universeData || universeData.items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-6 text-center text-xs text-slate-500 space-y-2">
            <p>{lang === 'ar' ? 'لا توجد نتائج مطابقة في الدليل العالمي لهذا البحث.' : 'No Worldwide Index entries matched these filters.'}</p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold"
              >
                {lang === 'ar' ? 'إعادة ضبط البحث' : 'Clear all filters'}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {universeData.items.map((item) => {
              const title = lang === 'ar' ? item.titleAr || item.title : item.title;
              const summary = lang === 'ar' ? item.summaryAr || item.summary : item.summary;
              const artCat =
                item.domain === 'tv'
                  ? 'tv'
                  : item.domain === 'radio'
                    ? 'radio'
                    : item.domain === 'music' || item.domain === 'podcast'
                      ? 'music'
                      : item.domain === 'movie'
                        ? 'movie'
                        : item.domain === 'series'
                          ? 'series'
                          : item.domain === 'football' || item.domain === 'sports'
                            ? 'sports'
                            : item.domain === 'event'
                              ? 'event'
                              : 'news';
              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <UniverseThumbnail
                      src={item.thumbnailUrl}
                      alt={title}
                      title={title}
                      category={artCat}
                      region={item.region}
                      providerName={item.creatorOrPublisher}
                      country={lang === 'ar' ? item.countryAr || item.country : item.country}
                      isLive={item.isLive}
                      lowDataMode={lowDataMode}
                      className="aspect-video w-full"
                    />
                    <div className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-amber-600 dark:text-amber-400 truncate">
                          {item.domain === 'movie' && item.contentFormat === 'full_feature'
                            ? 'FULL FILM'
                            : item.domain === 'movie' && item.contentFormat === 'trailer'
                              ? 'TRAILER'
                              : item.domain.toUpperCase()}{' '}
                          · {item.subCategory || regionLabel(lang, item.region)}
                        </span>
                        {item.isTrending && (
                          <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold shrink-0">
                            <Flame className="w-3 h-3" />
                            {lang === 'ar' ? 'رائج' : 'Trending'}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white line-clamp-2">
                        {title}
                      </h4>
                      {summary && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{summary}</p>
                      )}
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.creatorOrPublisher} · {item.country} · {item.sourceProvider}
                        {item.permissionStatus ? ` · ${item.permissionStatus}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {item.isPlayable ? (
                        <button
                          type="button"
                          onClick={() => onPlayUniverseItem(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {item.contentFormat === 'trailer'
                            ? lang === 'ar'
                              ? 'تشغيل الإعلان'
                              : 'Play Trailer'
                            : lang === 'ar'
                              ? 'تشغيل'
                              : 'Play'}
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {lang === 'ar' ? 'مصدر رسمي خارجي' : 'Official External'}
                        </span>
                      )}

                      {(item.domain === 'movie' || item.domain === 'series') && (
                        <button
                          type="button"
                          onClick={() => setSelectedCinemaItem(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-500"
                        >
                          <Info className="w-3.5 h-3.5 text-amber-500" />
                          {item.domain === 'series' ? (lang === 'ar' ? 'الحلقات' : 'Seasons') : lang === 'ar' ? 'التفاصيل' : 'Details'}
                        </button>
                      )}
                    </div>

                    {item.sourceUrl && (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-500"
                      >
                        <span>{lang === 'ar' ? 'المصدر' : 'Open Official'}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Matched Artists & Comedians Directory Profiles */}
      {bundle.matchedArtists && bundle.matchedArtists.length > 0 && (
        <section className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Mic2 className="w-4 h-4 text-amber-500" />
              {lang === 'ar' ? 'الفنانون والمواهب المطابقون' : 'Matched Artists & Comedians'} ({bundle.matchedArtists.length})
            </h3>
            {onJumpToArtists && (
              <button
                type="button"
                onClick={onJumpToArtists}
                className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
              >
                {lang === 'ar' ? 'فتح الدليل الكامل' : 'Open Artists Directory'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {bundle.matchedArtists.map((art) => (
              <div
                key={art.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-col justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-display font-bold text-slate-900 dark:text-white">{art.stageName}</p>
                  <p className="text-[11px] text-slate-500">
                    {art.country} · {art.roleType} · {art.verificationStatus === 'candidate_unverified' ? 'Candidate (Unverified)' : 'Verified'}
                  </p>
                </div>
                <p className="text-slate-600 dark:text-slate-400 line-clamp-2">{lang === 'ar' ? art.bioAr || art.bio : art.bio}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Countries & Artists Index */}
      {(bundle.countries.length > 0 || bundle.artists.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {bundle.countries.length > 0 && (
            <section className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4">
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
                <Globe2 className="w-4 h-4 text-amber-500" />
                {lang === 'ar' ? 'الدول' : 'Countries'} ({bundle.countries.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {bundle.countries.map((c) => (
                  <button
                    key={c.country}
                    type="button"
                    onClick={() => onJumpToCountry(c.region, c.country)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-amber-500 transition-colors"
                  >
                    {lang === 'ar' ? c.countryAr : c.country} · <span className="tabular-nums text-slate-500">{c.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {bundle.artists.length > 0 && (
            <section className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4">
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
                <Play className="w-4 h-4 text-amber-500" />
                {lang === 'ar' ? 'الفنانون والمذيعون' : 'Artists & Broadcasters'} ({bundle.artists.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {bundle.artists.map((a) => (
                  <button
                    key={a.name}
                    type="button"
                    onClick={() => {
                      const found = mediaItems.find((m) => m.id === a.sampleMediaId);
                      if (found) onPlayMedia(found);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-amber-500 transition-colors"
                  >
                    {a.name} · <span className="tabular-nums text-slate-500">{a.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Classic Curated Media Sections */}
      {mediaSections.map((section) =>
        section.items.length === 0 ? null : (
          <section key={section.title} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
              {section.title} <span className="text-sm font-normal text-slate-500 tabular-nums">({section.items.length})</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {section.items.map((item) => (
                <MediaCard
                  key={item.id}
                  item={item}
                  lang={lang}
                  isFavorite={favoriteIds.includes(item.id)}
                  isSaved={savedMediaIds.includes(item.id)}
                  isPlaying={activeMediaId === item.id}
                  onPlay={onPlayMedia}
                  onToggleFavorite={onToggleFavorite}
                  onToggleSave={onToggleSaveMedia}
                />
              ))}
            </div>
          </section>
        ),
      )}

      {/* Creators & Community Pages */}
      {(bundle.creators.length > 0 || bundle.communityPages.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {bundle.creators.length > 0 && (
            <section className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <h3 className="text-base font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-amber-500" />
                {lang === 'ar' ? 'المبدعون' : 'Creators'} ({bundle.creators.length})
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {bundle.creators.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{c.displayName}</p>
                      <p className="text-xs text-slate-500">
                        @{c.username} · {c.country} · <span className="tabular-nums">{c.followersCount}</span>{' '}
                        {lang === 'ar' ? 'متابع' : 'followers'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onJumpToCommunity}
                      className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      {lang === 'ar' ? 'عرض' : 'View'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {bundle.communityPages.length > 0 && (
            <section className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <h3 className="text-base font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-500" />
                {lang === 'ar' ? 'صفحات المجتمع' : 'Community Pages'} ({bundle.communityPages.length})
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {bundle.communityPages.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {lang === 'ar' ? p.nameAr : p.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {p.category} · {p.country} · {p.isPrivate ? t(lang, 'privateLabel') : t(lang, 'publicLabel')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onJumpToCommunity}
                      className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      {lang === 'ar' ? 'عرض' : 'View'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {totalCombined === 0 && !(bundle.matchedArtists && bundle.matchedArtists.length > 0) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 space-y-3">
          <p>{t(lang, 'emptyMedia')}</p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold"
            >
              {lang === 'ar' ? 'مسح الفلاتر' : 'Clear all filters'}
            </button>
          )}
        </div>
      )}

      <CinemaDetailModal
        item={selectedCinemaItem}
        lang={lang}
        lowDataMode={lowDataMode}
        onClose={() => setSelectedCinemaItem(null)}
        onPlayUniverseItem={onPlayUniverseItem}
        onSelectSimilar={(sim) => setSelectedCinemaItem(sim)}
      />
    </div>
  );
};
