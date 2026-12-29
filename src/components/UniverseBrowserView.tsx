import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flame,
  Globe2,
  Newspaper,
  Play,
  Cpu,
  Briefcase,
  Tv,
  Radio,
  Film,
  Music,
  PlaySquare,
  Baby,
  Calendar,
  ShieldCheck,
  Info,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { regionLabel } from '../i18n/translations.ts';
import { AUDIT_STATUS_LABELS, countryToFlag } from '../shared/mediaAudit.ts';
import type {
  LanguageCode,
  MediaAuditStatus,
  MediaItem,
  MediaRegion,
  PaginatedUniverseResponse,
  UniverseItem,
} from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';
import { CinemaDetailModal } from './CinemaDetailModal.tsx';
import { UniverseThumbnail } from './MediaArtwork.tsx';

export type UniverseHubMode =
  | 'news'
  | 'tech'
  | 'business'
  | 'trending'
  | 'tv'
  | 'radio'
  | 'cinema'
  | 'music'
  | 'video'
  | 'kids'
  | 'events';

interface UniverseBrowserViewProps {
  mode: UniverseHubMode;
  lang: LanguageCode;
  lowDataMode?: boolean;
  onPlayUniverseItem: (item: UniverseItem, nextEpisode?: UniverseItem | null) => Promise<void>;
  onJumpToMediaItem?: (item: MediaItem) => void;
}

const HUB_CONFIG: Record<
  UniverseHubMode,
  {
    titleEn: string;
    titleAr: string;
    subtitleEn: string;
    subtitleAr: string;
    domains: string;
    subFilters: { labelEn: string; labelAr: string; value: string }[];
  }
> = {
  news: {
    titleEn: 'Worldwide News & Information',
    titleAr: 'الأخبار والمعلومات العالمية',
    subtitleEn: 'BBC · Al Jazeera · DW · France 24 · Radio Tamazuj · Eye Radio · Africanews · GDELT Global Index',
    subtitleAr: 'بي بي سي · الجزيرة · دويتشه فيله · فرانس 24 · راديو تمازج · آي راديو · أفريكانوز',
    domains: 'news',
    subFilters: [
      { labelEn: 'All News', labelAr: 'كل الأخبار', value: '' },
      { labelEn: 'South Sudan News', labelAr: 'أخبار جنوب السودان', value: 'South Sudan' },
      { labelEn: 'African News', labelAr: 'أخبار أفريقيا', value: 'African' },
      { labelEn: 'Arab News', labelAr: 'الأخبار العربية', value: 'Arab' },
      { labelEn: 'Breaking News', labelAr: 'أخبار عاجلة', value: 'Breaking' },
      { labelEn: 'World News', labelAr: 'أخبار العالم', value: 'World' },
      { labelEn: 'Business News', labelAr: 'أخبار الأعمال', value: 'Business' },
      { labelEn: 'Technology News', labelAr: 'أخبار التقنية', value: 'Technology' },
      { labelEn: 'Science News', labelAr: 'أخبار العلوم', value: 'Science' },
    ],
  },
  tech: {
    titleEn: 'Technology & Future Innovation Hub',
    titleAr: 'مركز التقنية والابتكار والمستقبل',
    subtitleEn: 'Artificial Intelligence · Humanoid Robots · Space & Satellites · Engineering · Medical Tech · EVs · Manufacturers',
    subtitleAr: 'الذكاء الاصطناعي · الروبوتات البشرية · الفضاء والأقمار الصناعية · الهندسة · التقنية الطبية · المركبات الكهربائية',
    domains: 'tech',
    subFilters: [
      { labelEn: 'All Technology', labelAr: 'كل التقنية', value: '' },
      { labelEn: 'Artificial Intelligence', labelAr: 'الذكاء الاصطناعي', value: 'Intelligence' },
      { labelEn: 'Robots & Humanoids', labelAr: 'الروبوتات البشرية', value: 'Robot' },
      { labelEn: 'Space & Satellites', labelAr: 'الفضاء والأقمار الصناعية', value: 'Space' },
      { labelEn: 'Engineering & EVs', labelAr: 'الهندسة والمركبات الكهربائية', value: 'Engineering' },
      { labelEn: 'Science & Medical', labelAr: 'العلوم والطب', value: 'Science' },
    ],
  },
  business: {
    titleEn: 'Worldwide Business & Live Events',
    titleAr: 'الأعمال العالمية والفعاليات الكبرى',
    subtitleEn: 'African Business · Startups · E-Commerce · Tech Exhibitions · Concerts · Festivals · Awards',
    subtitleAr: 'الأعمال الأفريقية · الشركات الناشئة · المعارض التقنية · الحفلات · المهرجانات · الجوائز',
    domains: 'business,event',
    subFilters: [
      { labelEn: 'All Business & Events', labelAr: 'الكل', value: '' },
      { labelEn: 'African Business', labelAr: 'الأعمال الأفريقية', value: 'African' },
      { labelEn: 'Startups & Commerce', labelAr: 'الشركات الناشئة', value: 'Startup' },
      { labelEn: 'Tech Exhibitions', labelAr: 'المعارض التقنية', value: 'Exhibition' },
      { labelEn: 'Concerts & Festivals', labelAr: 'الحفلات والمهرجانات', value: 'Festival' },
    ],
  },
  trending: {
    titleEn: 'ONE JUNUBI Worldwide Trending',
    titleAr: 'الأكثر رواجاً في ون جنوبي والعالم',
    subtitleEn: 'Real-time cross-border discovery across South Sudan, Africa, Arab Countries, Europe, America, Asia & Worldwide',
    subtitleAr: 'استكشاف فوري عبر جنوب السودان وأفريقيا والعالم العربي وأوروبا وآسيا والعالم',
    domains: '',
    subFilters: [
      { labelEn: 'All Categories', labelAr: 'جميع الفئات', value: 'all' },
      { labelEn: 'Music', labelAr: 'الموسيقى', value: 'music' },
      { labelEn: 'Football', labelAr: 'كرة القدم', value: 'football' },
      { labelEn: 'Movies & Series', labelAr: 'الأفلام والمسلسلات', value: 'movie' },
      { labelEn: 'News', labelAr: 'الأخبار', value: 'news' },
      { labelEn: 'Technology', labelAr: 'التقنية', value: 'tech' },
      { labelEn: 'Events', labelAr: 'الفعاليات', value: 'event' },
    ],
  },
  tv: {
    titleEn: 'Expandable Global TV Directory',
    titleAr: 'دليل التلفزيون العالمي القابل للتوسع',
    subtitleEn: 'Worldwide public broadcasters, Kids & Animation TV, Sports TV & official live YouTube feeds',
    subtitleAr: 'قنوات تلفزيونية عالمية وقنوات الأطفال والرياضة والبث المباشر الرسمي',
    domains: 'tv',
    subFilters: [
      { labelEn: 'All Channels', labelAr: 'كل القنوات', value: '' },
      { labelEn: 'Playable Streams Only', labelAr: 'البث المباشر المتاح فقط', value: '__playable__' },
      { labelEn: 'Kids & Animation TV', labelAr: 'قنوات الأطفال والرسوم المتحركة', value: 'Kids' },
      { labelEn: 'Sports TV', labelAr: 'القنوات الرياضية', value: 'Sports TV' },
    ],
  },
  radio: {
    titleEn: 'Expandable Worldwide Radio Directory',
    titleAr: 'دليل الإذاعات العالمية المباشر',
    subtitleEn: 'Live music, sports, news, educational & cultural radio synced via Radio Browser global index',
    subtitleAr: 'إذاعات الموسيقى والرياضة والأخبار والثقافة والتعليم من حول العالم',
    domains: 'radio',
    subFilters: [
      { labelEn: 'All Radio', labelAr: 'كل الإذاعات', value: '' },
      { labelEn: 'Music Radio', labelAr: 'إذاعات الموسيقى', value: 'Music' },
      { labelEn: 'News Radio', labelAr: 'إذاعات الأخبار', value: 'News' },
      { labelEn: 'Sports Radio', labelAr: 'إذاعات الرياضة', value: 'Sports' },
      { labelEn: 'Cultural & Education', labelAr: 'الثقافة والتعليم', value: 'Cultural' },
    ],
  },
  cinema: {
    titleEn: 'International Movies, Classic Cinema & Series Index',
    titleAr: 'دليل الأفلام الحديثة والكلاسيكية والسينما الإقليمية والمسلسلات',
    subtitleEn: 'New releases, public-domain classic movies, regional cinema (Egypt, Nigeria, India, Korea, Japan, Europe) & series',
    subtitleAr: 'الإصدارات الحديثة والأفلام الكلاسيكية والسينما الإقليمية والمسلسلات العالمية',
    domains: 'movie,series',
    subFilters: [
      { labelEn: 'All Titles', labelAr: 'جميع العناوين', value: '' },
      { labelEn: 'Playable Cinema & Trailers', labelAr: 'أفلام وعروض قابلة للتشغيل', value: '__playable__' },
      { labelEn: 'New Releases', labelAr: 'الإصدارات الحديثة', value: 'New Release' },
      { labelEn: 'Classic Cinema', labelAr: 'السينما الكلاسيكية', value: 'Classic' },
      { labelEn: 'Regional Cinema', labelAr: 'السينما الإقليمية', value: 'Regional' },
      { labelEn: 'Drama & Series', labelAr: 'المسلسلات والدراما', value: 'Drama' },
    ],
  },
  music: {
    titleEn: 'Global Music, Artists & Podcast Index',
    titleAr: 'دليل الموسيقى العالمية والفنانين والبودكاست',
    subtitleEn: 'South Sudan · African · Arabic · European · American · Asian Music & Podcasts',
    subtitleAr: 'موسيقى جنوب السودان وأفريقيا والعالم العربي وأوروبا وأمريكا وآسيا والبودكاست',
    domains: 'music,podcast',
    subFilters: [
      { labelEn: 'All Audio', labelAr: 'الكل', value: '' },
      { labelEn: 'South Sudan & East Africa', labelAr: 'جنوب السودان وشرق أفريقيا', value: 'East Africa' },
      { labelEn: 'African Music', labelAr: 'الموسيقى الأفريقية', value: 'African' },
      { labelEn: 'Arabic Music', labelAr: 'الموسيقى العربية', value: 'Arabic' },
      { labelEn: 'European Music', labelAr: 'الموسيقى الأوروبية', value: 'European' },
      { labelEn: 'American Music', labelAr: 'الموسيقى الأمريكية', value: 'American' },
      { labelEn: 'Asian Music', labelAr: 'الموسيقى الآسيوية', value: 'Asian' },
      { labelEn: 'Podcasts', labelAr: 'البودكاست', value: 'Podcast' },
    ],
  },
  video: {
    titleEn: 'Video Channels, Shorts, Documentaries & Social Feeds',
    titleAr: 'قنوات الفيديو والوثائقيات والمقاطع الرسمية',
    subtitleEn: 'Authorized embedded playback & official creator attribution — never claiming third-party content as hosted locally',
    subtitleAr: 'عرض معتمد للمقاطع الرسمية مع نسبتها الكاملة لمصادرها الأصلية',
    domains: 'video',
    subFilters: [
      { labelEn: 'All Videos', labelAr: 'كل الفيديوهات', value: '' },
      { labelEn: 'News & Broadcasts', labelAr: 'الأخبار والبث الرسمي', value: 'News' },
      { labelEn: 'Kids & Family', labelAr: 'الأطفال والعائلة', value: 'Kids' },
      { labelEn: 'South Sudan', labelAr: 'جنوب السودان', value: 'South Sudan' },
      { labelEn: 'Documentaries & Space', labelAr: 'الوثائقيات والعلوم', value: 'Space' },
    ],
  },
  kids: {
    titleEn: 'Kids & Family Safe Zone',
    titleAr: 'قسم الأطفال والعائلة الآمن',
    subtitleEn: 'Educational animation, children television channels, cartoons & family-safe viewing strictly filtered from adult genres',
    subtitleAr: 'قنوات الأطفال والرسوم المتحركة والبرامج التعليمية الآمنة للعائلة بمعزل تام عن المحتوى غير المناسب',
    domains: 'tv,movie,series,video',
    subFilters: [
      { labelEn: 'All Kids Safe', labelAr: 'كل محتوى الأطفال', value: '' },
      { labelEn: 'Kids TV Channels', labelAr: 'قنوات تلفزيون الأطفال', value: 'Kids' },
      { labelEn: 'Animation & Cartoons', labelAr: 'الرسوم المتحركة', value: 'Animation' },
      { labelEn: 'Educational & Learning', labelAr: 'تعليمي وتربوي', value: 'Education' },
    ],
  },
  events: {
    titleEn: 'Global Live Events, Festivals & Exhibitions',
    titleAr: 'الفعاليات الحية والمهرجانات والمعارض العالمية',
    subtitleEn: 'Concerts, cultural celebrations, tech expos, summits, and official public broadcasts',
    subtitleAr: 'الحفلات الموسيقية والمهرجانات الثقافية والمعارض التقنية والبث العام الرسمي',
    domains: 'event',
    subFilters: [
      { labelEn: 'All Events', labelAr: 'جميع الفعاليات', value: '' },
      { labelEn: 'Music & Concerts', labelAr: 'الحفلات والمهرجانات', value: 'Festival' },
      { labelEn: 'Tech Exhibitions', labelAr: 'المعارض التقنية', value: 'Exhibition' },
    ],
  },
};

const CINEMA_GENRES = [
  { value: '', en: 'All Genres', ar: 'جميع التصنيفات' },
  { value: 'Drama', en: 'Drama', ar: 'دراما' },
  { value: 'Action', en: 'Action & Adventure', ar: 'أكشن ومغامرة' },
  { value: 'Comedy', en: 'Comedy', ar: 'كوميديا' },
  { value: 'Classic', en: 'Classic Cinema', ar: 'كلاسيكي' },
  { value: 'Documentary', en: 'Documentary', ar: 'وثائقي' },
  { value: 'Thriller', en: 'Thriller & Mystery', ar: 'إثارة وغموض' },
  { value: 'Kids', en: 'Family & Animation', ar: 'عائلي ورسوم' },
];

const CINEMA_COUNTRIES = ['Egypt', 'India', 'Russia', 'Nigeria', 'South Africa', 'United Kingdom', 'United States'];

const TRENDING_COUNTRIES = [
  'South Sudan',
  'Uganda',
  'Kenya',
  'Nigeria',
  'Ghana',
  'Tanzania',
  'Egypt',
  'Qatar',
  'United Kingdom',
  'United States',
  'India',
];

export const UniverseBrowserView: React.FC<UniverseBrowserViewProps> = ({
  mode,
  lang,
  lowDataMode = false,
  onPlayUniverseItem,
}) => {
  const cfg = HUB_CONFIG[mode];
  const [region, setRegion] = useState<MediaRegion | 'all'>('all');
  const [country, setCountry] = useState('');
  const [subFilter, setSubFilter] = useState('');
  const [cinemaFormat, setCinemaFormat] = useState<'all' | 'full_feature' | 'trailer' | 'series'>('all');
  const [cinemaGenre, setCinemaGenre] = useState('');
  const [kidsSafeLock, setKidsSafeLock] = useState(true);
  const [selectedCinemaItem, setSelectedCinemaItem] = useState<UniverseItem | null>(null);
  const [auditStatusFilter, setAuditStatusFilter] = useState<MediaAuditStatus | 'all'>('all');
  const [searchQ, setSearchQ] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<'recent' | 'trending' | 'title'>(
    mode === 'trending' ? 'trending' : 'recent',
  );
  const [data, setData] = useState<PaginatedUniverseResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setPage(1);
    setSubFilter(mode === 'trending' ? 'all' : '');
    setCountry('');
    setRegion('all');
    setCinemaFormat('all');
    setCinemaGenre('');
    setAuditStatusFilter('all');
    setSearchQ('');
    setSort(mode === 'trending' ? 'trending' : 'recent');
  }, [mode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('limit', lowDataMode ? '9' : '18');
    params.set('sort', sort);
    if (region !== 'all') params.set('region', region);
    if (country) params.set('country', country);
    if (auditStatusFilter !== 'all') params.set('auditStatus', auditStatusFilter);
    if (searchQ.trim()) params.set('q', searchQ.trim());

    if (mode === 'kids' && kidsSafeLock) {
      params.set('kidsOnly', 'true');
    }

    if (mode === 'cinema') {
      if (cinemaFormat === 'series') {
        params.set('domains', 'series');
      } else if (cinemaFormat === 'full_feature' || cinemaFormat === 'trailer') {
        params.set('domains', 'movie');
        params.set('contentFormat', cinemaFormat);
      } else {
        params.set('domains', cfg.domains);
      }
      if (cinemaGenre) params.set('genre', cinemaGenre);
    }

    if (mode === 'trending') {
      if (subFilter && subFilter !== 'all') params.set('domain', subFilter);
    } else {
      if (mode !== 'cinema' && cfg.domains) params.set('domains', cfg.domains);
      if (subFilter === '__playable__') {
        params.set('playableOnly', 'true');
      } else if (subFilter) {
        params.set('subCategory', subFilter);
      }
    }

    const endpoint = mode === 'trending' ? `/api/universe/trending?${params}` : `/api/universe/items?${params}`;
    apiRequest<PaginatedUniverseResponse>(endpoint)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) {
          setData({
            items: [],
            total: 0,
            page: 1,
            limit: lowDataMode ? 9 : 18,
            totalPages: 1,
            availableCountries: [],
            availableLanguages: [],
            availableProviders: [],
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, cfg.domains, region, country, auditStatusFilter, subFilter, cinemaFormat, cinemaGenre, kidsSafeLock, lowDataMode, searchQ, page, sort]);

  const HeaderIcon =
    mode === 'news'
      ? Newspaper
      : mode === 'tech'
        ? Cpu
        : mode === 'business'
          ? Briefcase
          : mode === 'trending'
            ? Flame
            : mode === 'tv'
              ? Tv
              : mode === 'radio'
                ? Radio
                : mode === 'cinema'
                  ? Film
                  : mode === 'music'
                    ? Music
                    : mode === 'kids'
                      ? Baby
                      : mode === 'events'
                        ? Calendar
                        : PlaySquare;

  return (
    <section className="space-y-6">
      {/* Header & Controls */}
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <HeaderIcon className="w-5 h-5 text-amber-500 shrink-0" />
              <h2 className="text-xl md:text-2xl font-display font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? cfg.titleAr : cfg.titleEn}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? cfg.subtitleAr : cfg.subtitleEn}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label={lang === 'ar' ? 'الترتيب' : 'Sort results'}
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as 'recent' | 'trending' | 'title');
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-white"
            >
              <option value="recent">{lang === 'ar' ? 'الأحدث' : 'Most Recent'}</option>
              <option value="trending">{lang === 'ar' ? 'الأكثر رواجاً' : 'Trending Score'}</option>
              <option value="title">{lang === 'ar' ? 'أبجدياً' : 'Title A–Z'}</option>
            </select>
          </div>
        </div>

        {/* Sub-category / Trending Category Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {cfg.subFilters.map((sf) => {
            const active = subFilter === sf.value || (mode === 'trending' && !subFilter && sf.value === 'all');
            return (
              <button
                key={sf.labelEn}
                type="button"
                onClick={() => {
                  setSubFilter(sf.value);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-amber-500/60'
                }`}
              >
                {lang === 'ar' ? sf.labelAr : sf.labelEn}
              </button>
            );
          })}
          {mode === 'kids' && (
            <button
              type="button"
              onClick={() => {
                setKidsSafeLock((v) => !v);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ms-auto ${
                kidsSafeLock
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-500'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {kidsSafeLock
                ? lang === 'ar'
                  ? 'قفل الأمان للأطفال مفعّل'
                  : 'Parental Kids Safe Lock: ON'
                : lang === 'ar'
                  ? 'تصفية عامة'
                  : 'Safe Lock: Relaxed'}
            </button>
          )}
        </div>

        {/* Cinema Format (Full Movies vs Trailers vs Series) + Genres + Regional Quick Picks */}
        {mode === 'cinema' && (
          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', en: 'All Formats', ar: 'جميع الصيغ' },
                    { id: 'full_feature', en: 'Full Movies', ar: 'أفلام كاملة' },
                    { id: 'trailer', en: 'Trailers', ar: 'إعلانات ترويجية' },
                    { id: 'series', en: 'Series & Seasons', ar: 'المسلسلات والمواسم' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => {
                      setCinemaFormat(fmt.id);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                      cinemaFormat === fmt.id
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {lang === 'ar' ? fmt.ar : fmt.en}
                  </button>
                ))}
              </div>

              <select
                aria-label={lang === 'ar' ? 'التصنيف الفني' : 'Cinema genre'}
                value={cinemaGenre}
                onChange={(e) => {
                  setCinemaGenre(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
              >
                {CINEMA_GENRES.map((g) => (
                  <option key={g.en} value={g.value}>
                    {lang === 'ar' ? g.ar : g.en}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-500">{lang === 'ar' ? 'سينما ودراما إقليمية:' : 'Regional Cinema & Drama:'}</span>
              {CINEMA_COUNTRIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setCountry(country === c ? '' : c);
                    setPage(1);
                  }}
                  className={`px-2 py-0.5 rounded text-xs transition-colors ${
                    country === c
                      ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-amber-500'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Region Filter + Search + Country Select */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="md:col-span-5 flex flex-wrap items-center gap-1.5">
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
            ).map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => {
                  setRegion(reg);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  region === reg
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {regionLabel(lang, reg)}
              </button>
            ))}
          </div>

          <div className="md:col-span-4">
            <input
              type="search"
              value={searchQ}
              onChange={(e) => {
                setSearchQ(e.target.value);
                setPage(1);
              }}
              placeholder={lang === 'ar' ? 'تصفية داخل هذا القسم...' : 'Filter within this hub...'}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="md:col-span-3 flex gap-2">
            <select
              aria-label={lang === 'ar' ? 'الدولة' : 'Filter by country'}
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                setPage(1);
              }}
              className="w-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-900 dark:text-white"
            >
              <option value="">{lang === 'ar' ? 'جميع الدول' : 'All Countries'}</option>
              {(data?.availableCountries?.length ? data.availableCountries : TRENDING_COUNTRIES).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              aria-label={lang === 'ar' ? 'حالة الفحص' : 'Verification status'}
              value={auditStatusFilter}
              onChange={(e) => {
                setAuditStatusFilter(e.target.value as MediaAuditStatus | 'all');
                setPage(1);
              }}
              className="w-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-900 dark:text-white"
            >
              <option value="all">{lang === 'ar' ? 'كل الحالات' : 'All Statuses'}</option>
              {(Object.keys(AUDIT_STATUS_LABELS) as MediaAuditStatus[]).map((st) => (
                <option key={st} value={st}>
                  {AUDIT_STATUS_LABELS[st][lang === 'ar' ? 'ar' : 'en']}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quick Country Switcher on Trending */}
        {mode === 'trending' && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs pt-1">
            <Globe2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? 'حسب الدولة:' : 'By Country:'}
            </span>
            {TRENDING_COUNTRIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCountry(country === c ? '' : c);
                  setPage(1);
                }}
                className={`px-2 py-0.5 rounded text-xs transition-colors ${
                  country === c
                    ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-amber-500'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums px-1">
        <span>
          {loading
            ? lang === 'ar'
              ? 'جارٍ التحديث...'
              : 'Loading directory...'
            : lang === 'ar'
              ? `${data?.total || 0} عنصر · صفحة ${data?.page || 1} من ${data?.totalPages || 1}`
              : `${data?.total || 0} directory records · Page ${data?.page || 1} of ${data?.totalPages || 1}`}
        </span>
        {data && data.availableProviders.length > 0 && (
          <span className="hidden sm:inline truncate max-w-md">
            {lang === 'ar' ? 'المصادر:' : 'Sources:'} {data.availableProviders.slice(0, 4).join(' · ')}
          </span>
        )}
      </div>

      {/* Content Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-56 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-4 flex flex-col justify-between"
            >
              <div className="h-4 w-2/3 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-3 w-full bg-slate-100 dark:bg-slate-800/60 rounded" />
              <div className="h-3 w-1/2 bg-slate-100 dark:bg-slate-800/60 rounded" />
            </div>
          ))}
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {lang === 'ar'
              ? 'لا توجد نتائج مطابقة لهذا الفلتر حالياً.'
              : 'No records matched this filter right now.'}
          </p>
          <p className="text-xs text-slate-500">
            {lang === 'ar'
              ? 'جرب إزالة فلتر الدولة أو المنطقة، أو قم بمزامنة المزودين من لوحة المالك.'
              : 'Try clearing the country filter or syncing providers in Owner Studio.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.items.map((item) => {
            const displayTitle = lang === 'ar' ? item.titleAr || item.title : item.title;
            const displaySummary = lang === 'ar' ? item.summaryAr || item.summary : item.summary;
            return (
              <article
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] overflow-hidden flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <div>
                  <UniverseThumbnail
                    src={item.thumbnailUrl}
                    alt={displayTitle}
                    title={displayTitle}
                    category={item.domain === 'tv' ? 'tv' : item.domain === 'radio' ? 'radio' : item.domain === 'music' ? 'music' : item.domain === 'movie' ? 'movie' : item.domain === 'series' ? 'series' : item.domain === 'football' || item.domain === 'sports' ? 'sports' : item.domain === 'event' ? 'event' : 'news'}
                    region={item.region}
                    providerName={item.sourceProvider}
                    country={lang === 'ar' ? item.countryAr || item.country : item.country}
                    isLive={item.isLive}
                    lowDataMode={lowDataMode}
                    className="aspect-video w-full"
                  />

                  <div className="p-4 space-y-2">
                    <div className="flex items-center flex-wrap gap-x-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-amber-600 dark:text-amber-400">
                        {item.domain === 'movie' && item.contentFormat === 'full_feature'
                          ? lang === 'ar'
                            ? 'فيلم كامل'
                            : 'Full Film'
                          : item.domain === 'movie' && item.contentFormat === 'trailer'
                            ? lang === 'ar'
                              ? 'إعلان ترويجي'
                              : 'Trailer'
                            : item.subCategory || item.domain}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {countryToFlag(item.country)} {lang === 'ar' ? item.countryAr : item.country}
                      </span>
                      {item.releaseYear && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{item.releaseYear}</span>
                        </>
                      )}
                      {item.metricValue !== null &&
                        !(
                          item.metricValue === item.releaseYear ||
                          (item.metricValue >= 1900 &&
                            item.metricValue <= 2100 &&
                            /box office|release|year|سنة|إصدار/i.test(item.metricLabel || ''))
                        ) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums font-mono">
                              {item.metricLabel}: {item.metricValue.toLocaleString()}
                            </span>
                          </>
                        )}
                    </div>

                    <h3 className="text-base font-display font-semibold text-slate-900 dark:text-white line-clamp-2">
                      {displayTitle}
                    </h3>

                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3">
                      {displaySummary}
                    </p>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 pt-1">
                      <p>
                        {lang === 'ar' ? 'المصدر:' : 'Attribution:'} {item.creatorOrPublisher} ({item.sourceProvider})
                      </p>
                      <p className="flex items-center flex-wrap gap-1.5">
                        <span
                          className={`font-semibold ${
                            item.auditStatus === 'VERIFIED_WORKING'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.auditStatus === 'OFFICIAL_WEBSITE_AVAILABLE'
                                ? 'text-sky-600 dark:text-sky-400'
                                : item.auditStatus === 'EXTERNAL_PLAYER_REQUIRED'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : item.auditStatus === 'OFFLINE' || item.auditStatus === 'STREAM_ERROR'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {AUDIT_STATUS_LABELS[item.auditStatus || 'UNDER_INVESTIGATION']?.[lang === 'ar' ? 'ar' : 'en'] || item.auditStatus}
                        </span>
                        {item.responseTimeMs !== null && item.responseTimeMs !== undefined && item.responseTimeMs > 0 && (
                          <span className="font-mono tabular-nums text-[10px] text-slate-400">
                            · {item.responseTimeMs}ms
                          </span>
                        )}
                      </p>
                      {item.watchProviders.length > 0 && (
                        <p className="truncate">
                          {lang === 'ar' ? 'متاح عبر:' : 'Available via:'} {item.watchProviders.join(' · ')}
                        </p>
                      )}
                      {item.lastCheckedAt && (
                        <p className="tabular-nums text-[10px] text-slate-400">
                          {lang === 'ar' ? 'آخر فحص:' : 'Checked:'} {item.lastCheckedAt.slice(0, 10)}
                        </p>
                      )}
                      {item.eventDate && (
                        <p className="tabular-nums">
                          {lang === 'ar' ? 'التاريخ:' : 'Date:'} {item.eventDate.slice(0, 10)}
                          {item.locationText ? ` · ${item.locationText}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {item.isPlayable ? (
                      <button
                        type="button"
                        onClick={() => onPlayUniverseItem(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors"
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
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {lang === 'ar' ? 'مصدر خارجي رسمي' : 'Official External'}
                      </span>
                    )}

                    {(item.domain === 'movie' || item.domain === 'series') && (
                      <button
                        type="button"
                        onClick={() => setSelectedCinemaItem(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-500"
                      >
                        <Info className="w-3.5 h-3.5 text-amber-500" />
                        {item.domain === 'series'
                          ? lang === 'ar'
                            ? 'الحلقات'
                            : 'Seasons'
                          : lang === 'ar'
                            ? 'التفاصيل'
                            : 'Details'}
                      </button>
                    )}
                  </div>

                  {item.sourceUrl && (
                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
                    >
                      <span>{lang === 'ar' ? 'فتح المصدر' : 'Open Official'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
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

      {/* Scalable Pagination */}
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] text-xs font-semibold disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
            {lang === 'ar' ? 'السابق' : 'Previous'}
          </button>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {page} / {data.totalPages}
          </span>
          <button
            type="button"
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] text-xs font-semibold disabled:opacity-40"
          >
            {lang === 'ar' ? 'التالي' : 'Next'}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </section>
  );
};
