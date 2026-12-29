import { ExternalLink, Keyboard, Monitor, Play, Search, ShieldCheck, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { categoryLabel, t } from '../i18n/translations.ts';
import { OFFICIAL_SERVICES } from '../shared/officialServices.ts';
import type { LanguageCode, MediaItem } from '../shared/types.ts';
import { MediaArtwork } from './MediaArtwork.tsx';
import { OfficialServicesPanel } from './OfficialServicesPanel.tsx';

interface SmartTVModeProps {
  open: boolean;
  lang: LanguageCode;
  mediaItems: MediaItem[];
  onPlayMedia: (item: MediaItem) => void;
  onExit: () => void;
}

type TvFilter = 'all' | 'tv' | 'radio' | 'movie' | 'sports' | 'services';

export const SmartTVMode: React.FC<SmartTVModeProps> = ({
  open,
  lang,
  mediaItems,
  onPlayMedia,
  onExit,
}) => {
  const [filter, setFilter] = useState<TvFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const servicesContainerRef = useRef<HTMLDivElement | null>(null);

  const visibleItems = useMemo(() => {
    if (filter === 'services') return [];
    const q = searchQuery.trim().toLowerCase();
    return mediaItems.filter((m) => {
      if (filter !== 'all' && m.category !== filter) return false;
      if (!q) return true;
      const haystack = `${m.title} ${m.titleAr || ''} ${m.providerName} ${m.country} ${m.countryAr || ''} ${m.category}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [mediaItems, filter, searchQuery]);

  const itemCount = filter === 'services' ? OFFICIAL_SERVICES.length : visibleItems.length;

  useEffect(() => {
    if (focusedIndex >= itemCount && itemCount > 0) {
      setFocusedIndex(0);
    }
  }, [itemCount, focusedIndex]);

  useEffect(() => {
    if (!open) return;
    if (filter === 'services') {
      const articles = servicesContainerRef.current?.querySelectorAll('article');
      const target = articles?.[focusedIndex];
      target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    const el = cardRefs.current[focusedIndex];
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open, filter, focusedIndex]);

  const handleFilterFromService = (query: string) => {
    setSearchQuery(query);
    setFilter('all');
    setFocusedIndex(0);
  };

  useEffect(() => {
    if (!open) return;
    const cols = filter === 'services' ? 3 : 4;
    const handleKey = (e: KeyboardEvent) => {
      // Let expanded theater player handle its own remote keys (Escape, Space, Arrows, etc.)
      if (document.querySelector('[data-player-mode="expanded"]')) {
        return;
      }

      const activeTag = document.activeElement?.tagName.toLowerCase();
      const isTyping = activeTag === 'input' || activeTag === 'textarea';

      if (e.key === 'Escape') {
        e.preventDefault();
        if (isTyping && searchQuery) {
          setSearchQuery('');
          return;
        }
        if (isTyping) {
          searchInputRef.current?.blur();
          return;
        }
        onExit();
        return;
      }

      if (e.key === 'Backspace' && !isTyping) {
        e.preventDefault();
        onExit();
        return;
      }

      if (e.key === '/' && !isTyping) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (isTyping) return;
      if (itemCount === 0) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setFocusedIndex((i) => Math.min(itemCount - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setFocusedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((i) => Math.min(itemCount - 1, i + cols));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((i) => Math.max(0, i - cols));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filter === 'services') {
          const svc = OFFICIAL_SERVICES[focusedIndex];
          if (svc?.canFilterInDirectory && svc.directoryQuery) {
            handleFilterFromService(svc.directoryQuery);
          } else if (svc?.officialUrl) {
            window.open(svc.officialUrl, '_blank', 'noopener,noreferrer');
          }
          return;
        }
        const target = visibleItems[focusedIndex];
        if (target) onPlayMedia(target);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, filter, visibleItems, itemCount, focusedIndex, searchQuery, onExit, onPlayMedia]);

  if (!open) return null;

  const tabs: Array<{ id: TvFilter; label: string; icon?: React.ReactNode }> = [
    { id: 'all', label: lang === 'ar' ? 'الكل' : 'All Channels & Media' },
    { id: 'tv', label: lang === 'ar' ? 'البث التلفزيوني' : 'Live TV' },
    { id: 'radio', label: lang === 'ar' ? 'الإذاعات' : 'Radio' },
    { id: 'movie', label: lang === 'ar' ? 'السينما' : 'Cinema' },
    { id: 'sports', label: lang === 'ar' ? 'الرياضة' : 'Sports' },
    {
      id: 'services',
      label: lang === 'ar' ? 'الخدمات الرسمية' : 'Official Services',
      icon: <ShieldCheck className="w-4 h-4" />,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ONE JUNUBI Smart TV Mode"
      className="tv-mode fixed inset-0 z-40 bg-[#07080B] text-white overflow-y-auto p-6 md:p-10"
    >
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center gap-4">
            <img
              src="/assets/aistudio/Glossy_One_Junubi_Emblem__1__-_Copy_3d43bf28.png"
              alt="ONE JUNUBI"
              className="w-12 h-12 rounded-xl bg-black object-contain"
            />
            <div>
              <h1 className="text-2xl md:text-3xl font-display font-bold tracking-tight flex items-center gap-2.5">
                <Monitor className="w-6 h-6 text-amber-400" />
                {t(lang, 'brandName')} · Smart TV
              </h1>
              <p className="text-sm text-slate-300">
                {lang === 'ar'
                  ? 'واجهة الشاشة الكبيرة المتوافقة مع الريموت — نص واضح وتحديد عالي التباين'
                  : '10-foot big-screen interface built for TV remotes, D-Pads, and keyboards'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-amber-400"
          >
            <X className="w-5 h-5" />
            {t(lang, 'exitSmartTv')}
          </button>
        </div>

        {/* Remote Shortcut Legend */}
        <div className="rounded-xl bg-[#10131A] border border-slate-800 px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-400">
            <Keyboard className="w-4 h-4" />
            {lang === 'ar' ? 'أزرار الريموت:' : 'Remote Controls:'}
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] text-white">
              ↑↓←→
            </kbd>{' '}
            {lang === 'ar' ? 'تنقل' : 'Navigate'}
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] text-white">
              Enter
            </kbd>{' '}
            {lang === 'ar' ? 'فتح / تشغيل' : 'Open / Play'}
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] text-white">
              Space
            </kbd>{' '}
            {lang === 'ar' ? 'تشغيل / إيقاف' : 'Play / Pause'}
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] text-white">
              M
            </kbd>{' '}
            {lang === 'ar' ? 'كتم الصوت' : 'Mute'}
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] text-white">
              C
            </kbd>{' '}
            {lang === 'ar' ? 'الترجمة' : 'Subtitles'}
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] text-white">
              F
            </kbd>{' '}
            {lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px] text-white">
              Esc / Back
            </kbd>{' '}
            {lang === 'ar' ? 'رجوع / خروج' : 'Return / Exit'}
          </span>
        </div>

        {/* Category Filter Tabs + Search Input */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2.5">
            {tabs.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFilter(f.id);
                  setFocusedIndex(0);
                }}
                className={`inline-flex items-center gap-2 px-5 py-3 rounded-xl text-base font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-amber-400 ${
                  filter === f.id
                    ? 'bg-amber-500 text-slate-950 shadow-lg'
                    : 'bg-slate-900 text-slate-200 border border-slate-800 hover:bg-slate-800'
                }`}
              >
                {f.icon}
                <span>{f.label}</span>
              </button>
            ))}
          </div>

          {filter !== 'services' && (
            <div className="relative w-full lg:w-80 shrink-0">
              <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setFocusedIndex(0);
                }}
                placeholder={
                  lang === 'ar' ? 'ابحث عن قناة أو دولة أو مزود...' : 'Search channels, countries, providers...'
                }
                aria-label={lang === 'ar' ? 'بحث في وضع التلفاز الذكي' : 'Search Smart TV channels'}
                className="w-full rounded-xl bg-slate-900 border border-slate-700 ps-10 pe-4 py-3 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/40"
              />
            </div>
          )}
        </div>

        {/* Content Area */}
        {filter === 'services' ? (
          <div ref={servicesContainerRef} className="space-y-4">
            <OfficialServicesPanel
              lang={lang}
              compact
              focusedIndex={focusedIndex}
              onFilterService={handleFilterFromService}
            />
            <p className="text-xs text-slate-400 flex items-center gap-1.5">
              <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
              {lang === 'ar'
                ? 'اضغط Enter على الخدمة المحددة للبحث في الدليل أو فتح البوابة الرسمية.'
                : 'Press Enter on the highlighted service to filter available entries or open its official portal.'}
            </p>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="rounded-2xl bg-[#10131A] border border-slate-800 p-12 text-center space-y-3">
            <p className="text-lg font-display font-semibold text-white">
              {lang === 'ar' ? 'لا توجد قنوات مطابقة لبحثك' : 'No matching channels or broadcasts found'}
            </p>
            <p className="text-sm text-slate-400">
              {lang === 'ar'
                ? 'جرب مسح نص البحث أو اختيار تصنيف آخر.'
                : 'Try clearing the search query or switching to another category tab.'}
            </p>
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFocusedIndex(0);
                }}
                className="px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400"
              >
                {lang === 'ar' ? 'عرض جميع القنوات' : 'Show All Channels'}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {visibleItems.map((item, idx) => {
              const title = lang === 'ar' ? item.titleAr || item.title : item.title;
              const isFocused = idx === focusedIndex;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    cardRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => onPlayMedia(item)}
                  onMouseEnter={() => setFocusedIndex(idx)}
                  onFocus={() => setFocusedIndex(idx)}
                  className={`text-start rounded-2xl overflow-hidden border-2 transition-transform bg-[#13151C] focus:outline-none ${
                    isFocused
                      ? 'border-amber-400 ring-4 ring-amber-400/40 scale-[1.03] shadow-2xl'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <MediaArtwork
                    title={title}
                    category={item.category}
                    region={item.region}
                    providerName={item.providerName}
                    isLive={item.isLive}
                  />
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base md:text-lg font-display font-bold text-white truncate">{title}</p>
                      <p className="text-xs md:text-sm text-slate-300 truncate">
                        {categoryLabel(lang, item.category)} · {lang === 'ar' ? item.countryAr : item.country}
                      </p>
                    </div>
                    <span className="w-10 h-10 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                      <Play className="w-5 h-5 fill-current" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
