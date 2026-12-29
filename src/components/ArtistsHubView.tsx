import { AlertCircle, CheckCircle2, ExternalLink, Mic2, Play, Radio, Search, Sparkles, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { regionLabel } from '../i18n/translations.ts';
import type { ArtistProfile, LanguageCode, MediaRegion, UniverseItem } from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';

interface ArtistsHubViewProps {
  lang: LanguageCode;
  onPlayUniverseItem: (item: UniverseItem) => Promise<void>;
}

const ROLE_FILTERS: { value: string; en: string; ar: string }[] = [
  { value: 'all', en: 'All Talent', ar: 'جميع المواهب' },
  { value: 'musician', en: 'Musicians', ar: 'الموسيقيون' },
  { value: 'comedian', en: 'Comedians', ar: 'الكوميديون' },
  { value: 'dj', en: 'DJs & Producers', ar: 'الدي جي والمنتجون' },
  { value: 'creator', en: 'Creators', ar: 'صناع المحتوى' },
];

const DISCOVERY_CHIPS: { id: string; en: string; ar: string }[] = [
  { id: 'all', en: 'All Profiles', ar: 'الكل' },
  { id: 'top', en: 'Top Featured', ar: 'المميزون' },
  { id: 'new', en: 'Newest Added', ar: 'الأحدث' },
  { id: 'comedy', en: 'Comedy', ar: 'الكوميديا' },
  { id: 'emerging', en: 'Emerging Talent', ar: 'مواهب صاعدة' },
  { id: 'african', en: 'African Talent', ar: 'مواهب أفريقية' },
  { id: 'international', en: 'International', ar: 'عالميون' },
];

export const ArtistsHubView: React.FC<ArtistsHubViewProps> = ({ lang, onPlayUniverseItem }) => {
  const [artists, setArtists] = useState<ArtistProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [region, setRegion] = useState<MediaRegion | 'all'>('all');
  const [role, setRole] = useState('all');
  const [verification, setVerification] = useState('all');
  const [discoveryChip, setDiscoveryChip] = useState('all');
  const [q, setQ] = useState('');

  const [selectedArtist, setSelectedArtist] = useState<ArtistProfile | null>(null);
  const [relatedItems, setRelatedItems] = useState<UniverseItem[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (region !== 'all') params.set('region', region);
    if (role !== 'all') params.set('role', role);
    if (verification !== 'all') params.set('verification', verification);
    if (q.trim()) params.set('q', q.trim());

    apiRequest<{ artists: ArtistProfile[] }>(`/api/universe/artists?${params}`)
      .then((res) => {
        if (active) setArtists(res.artists);
      })
      .catch(() => {
        if (active) setArtists([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [region, role, verification, q]);

  const openArtistDetail = async (artist: ArtistProfile) => {
    setSelectedArtist(artist);
    setRelatedItems([]);
    setLoadingDetail(true);
    try {
      const res = await apiRequest<{ artist: ArtistProfile; relatedItems: UniverseItem[] }>(
        `/api/universe/artists/${encodeURIComponent(artist.id)}`,
      );
      setSelectedArtist(res.artist);
      setRelatedItems(res.relatedItems);
    } catch {
      // keep base profile
    } finally {
      setLoadingDetail(false);
    }
  };

  const renderBadge = (status: ArtistProfile['verificationStatus']) => {
    if (status === 'official_channel') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">
          <CheckCircle2 className="w-3 h-3" />
          {lang === 'ar' ? 'قناة رسمية موثقة' : 'Official Channel'}
        </span>
      );
    }
    if (status === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[11px] font-semibold">
          <Sparkles className="w-3 h-3" />
          {lang === 'ar' ? 'ملف موثق' : 'Verified Profile'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
        <AlertCircle className="w-3 h-3" />
        {lang === 'ar' ? 'مرشح — بانتظار توثيق الروابط' : 'Candidate — Awaiting Verified Links'}
      </span>
    );
  };

  const displayedArtists = React.useMemo(() => {
    let list = [...artists];
    if (discoveryChip === 'top') {
      list = list.filter((a) => a.isFeatured || a.verificationStatus === 'official_channel');
    } else if (discoveryChip === 'new') {
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } else if (discoveryChip === 'comedy') {
      list = list.filter(
        (a) => a.roleType === 'comedian' || a.categoryTags.some((t) => t.toLowerCase().includes('comedy')),
      );
    } else if (discoveryChip === 'emerging') {
      list = list.filter((a) => a.verificationStatus === 'candidate_unverified' || a.verificationStatus === 'verified');
    } else if (discoveryChip === 'african') {
      list = list.filter((a) => a.region === 'africa' || a.region === 'south_sudan' || a.region === 'arabic');
    } else if (discoveryChip === 'international') {
      list = list.filter((a) => a.region !== 'south_sudan' && a.region !== 'africa');
    }
    return list;
  }, [artists, discoveryChip]);

  return (
    <section className="space-y-6">
      {/* Header & Filters */}
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl md:text-2xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <Mic2 className="w-5 h-5 text-amber-500" />
              {lang === 'ar' ? 'دليل الفنانين والكوميديين والمواهب' : 'Artists, Comedians & Talent Directory'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'فنانو جنوب السودان وأفريقيا والعالم العربي والعالم — مع تمييز واضح بين الحسابات الموثقة والمرشحين بانتظار التحقق.'
                : 'South Sudanese, African, Arabic, and international artists & creators — transparently distinguishing verified profiles from unverified candidates.'}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {displayedArtists.length} {lang === 'ar' ? 'فنان/موهبة' : 'profiles'}
          </span>
        </div>

        {/* Curated Discovery Chips */}
        <div className="flex flex-wrap gap-1.5">
          {DISCOVERY_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setDiscoveryChip(chip.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                discoveryChip === chip.id
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-500'
              }`}
            >
              {lang === 'ar' ? chip.ar : chip.en}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={lang === 'ar' ? 'ابحث باسم الفنان أو الدولة...' : 'Search by artist, comedian, or country...'}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 ps-9 pe-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>

          <select
            aria-label={lang === 'ar' ? 'المنطقة' : 'Region'}
            value={region}
            onChange={(e) => setRegion(e.target.value as MediaRegion | 'all')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            {(['all', 'south_sudan', 'africa', 'arabic', 'europe', 'asia', 'north_america'] as const).map((r) => (
              <option key={r} value={r}>
                {regionLabel(lang, r)}
              </option>
            ))}
          </select>

          <select
            aria-label={lang === 'ar' ? 'حالة التوثيق' : 'Verification status'}
            value={verification}
            onChange={(e) => setVerification(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">{lang === 'ar' ? 'كل الحالات' : 'All Statuses'}</option>
            <option value="official_channel">{lang === 'ar' ? 'قنوات رسمية' : 'Official Channels'}</option>
            <option value="verified">{lang === 'ar' ? 'موثق' : 'Verified Profiles'}</option>
            <option value="candidate_unverified">{lang === 'ar' ? 'مرشح بانتظار التوثيق' : 'Candidate (Unverified)'}</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ROLE_FILTERS.map((rf) => (
            <button
              key={rf.value}
              type="button"
              onClick={() => setRole(rf.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                role === rf.value
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {lang === 'ar' ? rf.ar : rf.en}
            </button>
          ))}
        </div>
      </div>

      {/* Directory Grid */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-8 text-center text-xs text-slate-500">
          {lang === 'ar' ? 'جارٍ تحميل دليل الفنانين...' : 'Loading artists directory...'}
        </div>
      ) : displayedArtists.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-8 text-center text-xs text-slate-500">
          {lang === 'ar' ? 'لا يوجد فنانون مطابقون لهذا البحث.' : 'No artist profiles matched your filters.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayedArtists.map((artist) => (
            <article
              key={artist.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-5 flex flex-col justify-between gap-4 hover:border-amber-500/60 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500/20 to-red-500/20 border border-amber-500/30 flex items-center justify-center font-display font-bold text-amber-600 dark:text-amber-400 shrink-0">
                      {artist.stageName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">
                        {artist.stageName}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {artist.country} · {artist.roleType}
                      </p>
                    </div>
                  </div>
                </div>

                <div>{renderBadge(artist.verificationStatus)}</div>

                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3">
                  {lang === 'ar' ? artist.bioAr || artist.bio : artist.bio}
                </p>

                {artist.latestRelease && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate">{artist.latestRelease}</span>
                  </p>
                )}

                {artist.categoryTags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {artist.categoryTags.slice(0, 4).map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-[10px] font-medium text-slate-600 dark:text-slate-400"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openArtistDetail(artist)}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                >
                  {lang === 'ar' ? 'عرض الملف والأعمال' : 'View Profile'}
                </button>
                {artist.socialLinks.youtube && (
                  <a
                    href={artist.socialLinks.youtube}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-red-500 hover:underline"
                  >
                    YouTube <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Artist Detail Modal / Drawer */}
      {selectedArtist && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedArtist.stageName}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                  {selectedArtist.stageName}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedArtist.name} · {selectedArtist.country} · {selectedArtist.roleType}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedArtist(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>{renderBadge(selectedArtist.verificationStatus)}</div>

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {lang === 'ar' ? selectedArtist.bioAr || selectedArtist.bio : selectedArtist.bio}
            </p>

            {/* Verified External Social Links */}
            <div className="flex flex-wrap gap-2">
              {Object.entries(selectedArtist.socialLinks).map(([platform, url]) =>
                url ? (
                  <a
                    key={platform}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-amber-500"
                  >
                    <span className="capitalize">{platform}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : null,
              )}
              {Object.values(selectedArtist.socialLinks).filter(Boolean).length === 0 && (
                <p className="text-xs text-slate-500 italic">
                  {lang === 'ar'
                    ? 'لم يتم ربط روابط رسمية بعد — يمكن للمالك إضافتها بعد التحقق.'
                    : 'No verified external profile links added yet — Owner Studio can attach verified links once confirmed.'}
                </p>
              )}
            </div>

            {/* Matching Catalog Music & Videos */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'الأعمال المرتبطة في الدليل' : 'Matched Catalog Audio & Video'}
              </h4>
              {loadingDetail ? (
                <p className="text-xs text-slate-500">{lang === 'ar' ? 'جارٍ البحث...' : 'Searching catalog...'}</p>
              ) : relatedItems.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {lang === 'ar'
                    ? 'لا توجد مقاطع مرتبطة في الفهرس حالياً.'
                    : 'No linked playable tracks or videos indexed for this artist yet.'}
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {relatedItems.map((it) => (
                    <div
                      key={it.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">{it.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {it.domain} · {it.sourceProvider}
                        </p>
                      </div>
                      {it.isPlayable ? (
                        <button
                          type="button"
                          onClick={() => onPlayUniverseItem(it)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold shrink-0"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          {lang === 'ar' ? 'تشغيل' : 'Play'}
                        </button>
                      ) : (
                        <a
                          href={it.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-amber-500 font-semibold shrink-0"
                        >
                          Open
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
