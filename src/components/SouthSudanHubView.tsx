import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe2,
  Info,
  Newspaper,
  Play,
  Radio,
  Search,
  Tv,
  Video,
  Youtube,
  Music,
  Building2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  DISCOVERY_DIRECTORIES_NOTES,
  SOUTH_SUDAN_DIRECTORY,
  SOUTH_SUDAN_SECTIONS,
  getSouthSudanSummaryCounts,
  type SouthSudanMediaEntry,
  type SouthSudanSectionId,
} from '../shared/southSudanDirectory.ts';
import type { LanguageCode, MediaItem } from '../shared/types.ts';

interface SouthSudanHubViewProps {
  lang: LanguageCode;
  onPlayMedia: (item: MediaItem) => void;
}

const SECTION_ICONS: Record<SouthSudanSectionId, React.ReactNode> = {
  national_tv: <Tv className="w-4 h-4" />,
  commercial_tv: <Building2 className="w-4 h-4" />,
  community_regional_tv: <Globe2 className="w-4 h-4" />,
  news_tv: <Newspaper className="w-4 h-4" />,
  entertainment: <Music className="w-4 h-4" />,
  radio: <Radio className="w-4 h-4" />,
  digital_media: <Newspaper className="w-4 h-4" />,
  online_video: <Video className="w-4 h-4" />,
};

function toPlayableMediaItem(entry: SouthSudanMediaEntry): MediaItem {
  const category =
    entry.domain === 'tv'
      ? 'tv'
      : entry.domain === 'radio'
        ? 'radio'
        : entry.domain === 'music'
          ? 'music'
          : entry.domain === 'news'
            ? 'news'
            : entry.youtubeId
              ? 'youtube_video'
              : 'youtube_channel';
  return {
    id: entry.id,
    title: entry.name,
    titleAr: entry.nameAr,
    description: entry.descriptionEn,
    descriptionAr: entry.descriptionAr,
    category,
    region: 'africa',
    country: 'South Sudan',
    countryAr: 'جنوب السودان',
    language: entry.language,
    artistOrHost: entry.owner,
    providerName: entry.owner,
    streamUrl: entry.streamUrl,
    youtubeId: entry.youtubeId,
    fallbackUrl: entry.officialWebsite || entry.officialSocialUrl,
    playbackKind:
      entry.playbackMode === 'direct_audio'
        ? 'audio'
        : entry.playbackMode === 'youtube_embed'
          ? 'youtube'
          : 'external',
    isLive: entry.domain === 'tv' || entry.domain === 'radio',
    isVip: false,
    isFeatured: entry.section === 'national_tv',
    isActive: true,
    viewsCount: 0,
    createdAt: new Date().toISOString(),
  };
}

export const SouthSudanHubView: React.FC<SouthSudanHubViewProps> = ({ lang, onPlayMedia }) => {
  const [activeSection, setActiveSection] = useState<'all' | SouthSudanSectionId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'playable' | 'portal' | 'unavailable'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const summary = useMemo(() => getSouthSudanSummaryCounts(), []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SOUTH_SUDAN_DIRECTORY.filter((item) => {
      if (activeSection !== 'all' && item.section !== activeSection) return false;
      if (statusFilter === 'playable' && item.playbackMode !== 'direct_audio' && item.playbackMode !== 'youtube_embed') {
        return false;
      }
      if (statusFilter === 'portal' && item.playbackMode !== 'external_portal') return false;
      if (statusFilter === 'unavailable' && item.playbackMode !== 'unavailable') return false;
      if (!q) return true;
      const hay = `${item.name} ${item.nameAr} ${item.cityOrRegion} ${item.owner} ${item.language} ${item.frequencyOrHandle || ''} ${item.descriptionEn}`.toLowerCase();
      return hay.includes(q);
    });
  }, [activeSection, statusFilter, searchQuery]);

  const statusBadge = (entry: SouthSudanMediaEntry) => {
    if (entry.auditStatus === 'VERIFIED_WORKING') {
      return {
        label: lang === 'ar' ? 'يعمل مباشرة' : 'Verified Working',
        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
        icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
      };
    }
    if (entry.playbackMode === 'youtube_embed') {
      return {
        label: lang === 'ar' ? 'بث يوتيوب رسمي' : 'Official YouTube Embed',
        cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
        icon: <Youtube className="w-3 h-3 shrink-0" />,
      };
    }
    if (entry.auditStatus === 'OFFICIAL_WEBSITE_AVAILABLE') {
      return {
        label: lang === 'ar' ? 'الموقع الرسمي متاح' : 'Official Portal (External)',
        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
        icon: <ExternalLink className="w-3 h-3 shrink-0" />,
      };
    }
    if (entry.auditStatus === 'TEMPORARILY_UNAVAILABLE') {
      return {
        label: lang === 'ar' ? 'غير متاح مؤقتاً' : 'Temporarily Unavailable',
        cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
        icon: <AlertTriangle className="w-3 h-3 shrink-0" />,
      };
    }
    return {
      label: lang === 'ar' ? 'قيد التحقق' : 'Under Investigation',
      cls: 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700',
      icon: <Info className="w-3 h-3 shrink-0" />,
    };
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 md:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <p className="text-[11px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400 font-semibold">
              {lang === 'ar'
                ? 'جنوب السودان · الدليل الإعلامي الموثق'
                : 'South Sudan · Verified Media Collection'}
            </p>
            <h1 className="text-2xl md:text-3xl font-display font-bold text-slate-900 dark:text-white">
              {lang === 'ar'
                ? 'مكتبة إعلام جنوب السودان الكاملة'
                : 'South Sudan Television, Radio & Digital Media Hub'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {lang === 'ar'
                ? 'مجموعة مخصصة تضم التلفزيون الوطني والتجاري والإقليمي والإذاعات والصحافة الرقمية وقنوات يوتيوب الرسمية، مع توضيح حالة التشغيل الحقيقية لكل مصدر.'
                : 'Dedicated directory spanning national, commercial & regional TV, FM radio, digital press, entertainment, and official YouTube channels — with real tested HTTP status and honest playback labels.'}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0 w-full sm:w-auto">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-center">
              <p className="text-xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
                {summary.total}
              </p>
              <p className="text-[10px] text-slate-500 uppercase tracking-wide">
                {lang === 'ar' ? 'إجمالي السجلات' : 'Total Sources'}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-center">
              <p className="text-xl font-display font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {summary.verifiedPlayable}
              </p>
              <p className="text-[10px] text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">
                {lang === 'ar' ? 'يعمل الآن' : 'Playable Now'}
              </p>
            </div>
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-center">
              <p className="text-xl font-display font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {summary.officialPortal}
              </p>
              <p className="text-[10px] text-amber-700 dark:text-amber-300 uppercase tracking-wide">
                {lang === 'ar' ? 'بوابات رسمية' : 'Official Portals'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-center">
              <p className="text-xl font-display font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                {summary.unavailableOrInvestigating}
              </p>
              <p className="text-[10px] text-slate-500 uppercase tracking-wide">
                {lang === 'ar' ? 'غير متاح / تحقق' : 'Unavailable / Check'}
              </p>
            </div>
          </div>
        </div>

        {/* Search + Playback Status Filter */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'ابحث عن SSBC أو Eye Radio أو مدينة أو تردد...'
                  : 'Search SSBC, Eye Radio, Capital FM, city, frequency, owner...'
              }
              aria-label="Search South Sudan media directory"
              className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 ps-10 pe-4 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: lang === 'ar' ? 'الكل' : 'All Statuses' },
                { id: 'playable', label: lang === 'ar' ? 'يعمل الآن' : 'Playable Now' },
                { id: 'portal', label: lang === 'ar' ? 'بوابة خارجية' : 'Official Portal' },
                { id: 'unavailable', label: lang === 'ar' ? 'غير متاح' : 'Unavailable' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                  statusFilter === opt.id
                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-500'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* All 8 Required Section Tabs */}
        <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveSection('all')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
              activeSection === 'all'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <span>{lang === 'ar' ? 'جميع الأقسام' : 'All 8 Sections'}</span>
            <span className="font-mono opacity-75">({summary.total})</span>
          </button>
          {SOUTH_SUDAN_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeSection === sec.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {SECTION_ICONS[sec.id]}
              <span>{lang === 'ar' ? sec.labelAr : sec.labelEn}</span>
              <span className="font-mono opacity-75">({summary.bySection[sec.id]})</span>
            </button>
          ))}
        </div>
      </section>

      {/* Media Cards Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
          <p className="text-base font-display font-semibold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'لا توجد مصادر مطابقة' : 'No matching South Sudan sources found'}
          </p>
          <p className="text-xs text-slate-500">
            {lang === 'ar' ? 'جرب تغيير الفلتر أو البحث.' : 'Try clearing your search or choosing another status filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((entry) => {
            const badge = statusBadge(entry);
            const canPlayHere = entry.playbackMode === 'direct_audio' || entry.playbackMode === 'youtube_embed';
            const secMeta = SOUTH_SUDAN_SECTIONS.find((s) => s.id === entry.section);
            return (
              <article
                key={entry.id}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        {secMeta ? (lang === 'ar' ? secMeta.labelAr : secMeta.labelEn) : entry.section}
                        {entry.frequencyOrHandle ? ` · ${entry.frequencyOrHandle}` : ''}
                      </p>
                      <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white mt-0.5">
                        {lang === 'ar' ? entry.nameAr : entry.name}
                      </h3>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold ${badge.cls}`}>
                      {badge.icon}
                      <span>{badge.label}</span>
                    </span>
                    {entry.httpStatus !== null && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                        HTTP {entry.httpStatus}
                        {entry.responseTimeMs ? ` · ${entry.responseTimeMs}ms` : ''}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {lang === 'ar' ? entry.descriptionAr : entry.descriptionEn}
                  </p>

                  <dl className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 pt-1">
                    <div>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {lang === 'ar' ? 'الموقع:' : 'Location:'}
                      </span>{' '}
                      {entry.cityOrRegion} · {entry.language}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {lang === 'ar' ? 'الجهة المالكة:' : 'Broadcaster:'}
                      </span>{' '}
                      {entry.owner}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {lang === 'ar' ? 'مصدر التحقق:' : 'Source:'}
                      </span>{' '}
                      {entry.discoverySource}
                    </div>
                  </dl>
                  {entry.notesEn && (
                    <p className="text-[11px] italic text-slate-500 dark:text-slate-400 border-s-2 border-amber-500/40 ps-2">
                      {entry.notesEn}
                    </p>
                  )}
                </div>

                {(canPlayHere || entry.officialWebsite || entry.officialSocialUrl) && (
                  <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                    {canPlayHere && (
                      <button
                        type="button"
                        onClick={() => onPlayMedia(toPlayableMediaItem(entry))}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{lang === 'ar' ? 'تشغيل في المشغل' : 'Play in Unified Player'}</span>
                      </button>
                    )}
                    {entry.officialWebsite && (
                      <a
                        href={entry.officialWebsite}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:border-amber-500"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{lang === 'ar' ? 'الموقع الرسمي' : 'Official Site'}</span>
                      </a>
                    )}
                    {entry.officialSocialUrl && entry.officialSocialUrl !== entry.officialWebsite && (
                      <a
                        href={entry.officialSocialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:border-amber-500"
                      >
                        <Youtube className="w-3 h-3" />
                        <span>{lang === 'ar' ? 'القناة / المنصة' : 'Channel / Alt'}</span>
                      </a>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Discovery Resources Transparency Panel */}
      <section className="rounded-2xl bg-slate-100/70 dark:bg-[#10131A] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Info className="w-4 h-4 text-amber-500" />
          {lang === 'ar'
            ? 'مصادر البحث والاستكشاف (ليست موافقات بث تلقائية)'
            : 'Research & Discovery Resources (Not Automatically Approved Broadcasters)'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {DISCOVERY_DIRECTORIES_NOTES.map((dir) => (
            <div
              key={dir.name}
              className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-3 space-y-1"
            >
              <a
                href={dir.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-display font-bold text-slate-900 dark:text-white hover:text-amber-500 inline-flex items-center gap-1"
              >
                <span>{dir.name}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <p className="text-[10px] font-mono text-amber-600 dark:text-amber-400">{dir.status}</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">{dir.role}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
