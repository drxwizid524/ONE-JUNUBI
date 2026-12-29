import {
  Bookmark,
  Briefcase,
  Compass,
  Cpu,
  Crown,
  Download,
  Film,
  Flame,
  Globe,
  HardDrive,
  Home,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Monitor,
  Moon,
  Music,
  Newspaper,
  Play,
  PlaySquare,
  Radio,
  Search,
  Shield,
  Sun,
  Trophy,
  Tv,
  Users,
  WifiOff,
  X,
  Baby,
  Mic2,
  Share2,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArtistsHubView } from './components/ArtistsHubView.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { CompanySocialHubView } from './components/CompanySocialHubView.tsx';
import { ContactModal } from './components/ContactModal.tsx';
import { ContinueWatchingShelf } from './components/ContinueWatchingShelf.tsx';
import { InstallCenterModal } from './components/InstallCenterModal.tsx';
import { LiveStatsBar } from './components/LiveStatsBar.tsx';
import { MediaArtwork, UniverseThumbnail } from './components/MediaArtwork.tsx';
import { MediaCard } from './components/MediaCard.tsx';
import { OfficialPromosGrid, OfficialShowcaseCarousel } from './components/OfficialShowcaseCarousel.tsx';
import { OwnerDashboardView } from './components/OwnerDashboardView.tsx';
import { ProfileSettingsModal } from './components/ProfileSettingsModal.tsx';
import { SearchDiscoveryView } from './components/SearchDiscoveryView.tsx';
import { SmartTVMode } from './components/SmartTVMode.tsx';
import { SocialCommunityView } from './components/SocialCommunityView.tsx';
import { SouthSudanHubView } from './components/SouthSudanHubView.tsx';
import { SportsUniverseView } from './components/SportsUniverseView.tsx';
import { UnifiedMediaPlayer } from './components/UnifiedMediaPlayer.tsx';
import { UniverseBrowserView } from './components/UniverseBrowserView.tsx';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { usePWAInstall } from './hooks/usePWAInstall.ts';
import { categoryLabel, regionLabel, t } from './i18n/translations.ts';
import type {
  AnnouncementItem,
  CategoryRecord,
  CommunityPage,
  CompanyInfo,
  ContinueWatchingItem,
  FollowRequestItem,
  LanguageCode,
  MediaCategory,
  MediaItem,
  MediaRegion,
  NotificationItem,
  OAuthProviderStatus,
  OfficialAnthemConfig,
  PlatformSettings,
  PublicCreator,
  ThemeMode,
  UniverseItem,
  UserProfile,
  VipPlan,
} from './shared/types.ts';
import { universeItemToMediaItem } from './shared/universeUtils.ts';
import {
  apiRequest,
  clearOfflineQueue,
  enqueueOfflineAction,
  getOfflineQueue,
  loadOfflineCatalogSnapshot,
  saveOfflineCatalogSnapshot,
  setMemorySessionToken,
} from './utils/apiClient.ts';
import {
  continueWatchingToMediaItem,
  isResumableMedia,
  loadLocalContinueWatching,
  mergeContinueWatchingLists,
  removeFromContinueWatchingList,
  saveLocalContinueWatching,
  upsertContinueWatchingList,
} from './utils/continueWatching.ts';

type NavDestination =
  | 'discover'
  | 'trending'
  | 'tv'
  | 'radio'
  | 'cinema'
  | 'kids'
  | 'music'
  | 'artists'
  | 'football'
  | 'sports'
  | 'youtube'
  | 'company_social'
  | 'south_sudan'
  | 'news'
  | 'tech'
  | 'business'
  | 'search'
  | 'community'
  | 'saved'
  | 'owner';

interface BootstrapPayload {
  mediaItems: MediaItem[];
  categories: CategoryRecord[];
  announcements: AnnouncementItem[];
  vipPlans: VipPlan[];
  settings: PlatformSettings;
  company: CompanyInfo;
  officialAnthem?: OfficialAnthemConfig | null;
  creators: PublicCreator[];
  communityPages: CommunityPage[];
  oauthProviders: OAuthProviderStatus[];
  ownerClaimed: boolean;
  ownerPasscodeConfigured: boolean;
  userState: {
    favoriteIds: string[];
    savedMediaIds: string[];
    savedPostIds: string[];
    historyMediaIds: string[];
    continueWatching?: ContinueWatchingItem[];
    notifications: NotificationItem[];
    followRequests: FollowRequestItem[];
  };
}

const DEFAULT_COMPANY: CompanyInfo = {
  platformName: 'ONE JUNUBI',
  sloganEn: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
  sloganAr: 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد',
  aboutEn: 'ONE JUNUBI worldwide media, broadcasting, entertainment, and social platform.',
  aboutAr: 'منصة ون جنوبي العالمية للبث والإعلام والترفيه والتواصل الاجتماعي.',
  contactEmail: 'onejunubi.2020@gmail.com',
  contactPhone: '+20 114 948 3721',
  whatsapp: '+20 114 948 3721',
  headquarters: 'Cairo, Egypt',
  copyrightText: '© 2026 ONE JUNUBI Worldwide Media Platform',
};

const DEFAULT_SETTINGS: PlatformSettings = {
  defaultLanguage: 'en',
  defaultTheme: 'dark',
  allowPublicRegistration: true,
  offlineSyncEnabled: true,
  autoBackupIntervalHours: 6,
  featuredHeroMediaId: 'tv-aje-live',
  showCommunityStories: true,
  showAnnouncementsBar: true,
};

export default function App() {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled } = usePWAInstall();

  const [lang, setLang] = useState<LanguageCode>(() => {
    const saved = localStorage.getItem('oj_lang');
    return saved === 'ar' ? 'ar' : 'en';
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('oj_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [lowDataMode, setLowDataMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('oj_low_data');
    if (saved === 'true' || saved === 'false') return saved === 'true';
    const navConn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    return Boolean(navConn?.saveData);
  });

  const [activeNav, setActiveNav] = useState<NavDestination>('discover');
  const [regionFilter, setRegionFilter] = useState<MediaRegion | 'all'>('all');
  const [countryFilter, setCountryFilter] = useState<string>('');
  const [quickSearch, setQuickSearch] = useState('');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(() =>
    loadOfflineCatalogSnapshot<BootstrapPayload>(),
  );
  const [loading, setLoading] = useState(true);
  const [syncingOffline, setSyncingOffline] = useState(false);

  // Unified Player State
  const [activeMedia, setActiveMedia] = useState<MediaItem | null>(null);
  const [playerExpanded, setPlayerExpanded] = useState(false);
  const [playerQueue, setPlayerQueue] = useState<MediaItem[]>([]);
  const [queuedNextEpisode, setQueuedNextEpisode] = useState<UniverseItem | null>(null);
  const [resumePositionSec, setResumePositionSec] = useState<number>(0);
  const [continueWatching, setContinueWatching] = useState<ContinueWatchingItem[]>(() =>
    loadLocalContinueWatching(),
  );

  // Modals
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [smartTvOpen, setSmartTvOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);

  // Toast feedback
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(null), 4000);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  // Apply theme & RTL/LTR direction cleanly
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('oj_theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('oj_lang', lang);
  }, [lang]);

  useEffect(() => {
    localStorage.setItem('oj_low_data', String(lowDataMode));
  }, [lowDataMode]);

  const fetchBootstrap = useCallback(async () => {
    try {
      const data = await apiRequest<BootstrapPayload>('/api/bootstrap');
      setBootstrap(data);
      saveOfflineCatalogSnapshot(data);
      if (data.userState?.continueWatching && data.userState.continueWatching.length > 0) {
        setContinueWatching((prev) => {
          const merged = mergeContinueWatchingLists(data.userState.continueWatching || [], prev);
          saveLocalContinueWatching(merged);
          return merged;
        });
      }
    } catch {
      const cached = loadOfflineCatalogSnapshot<BootstrapPayload>();
      if (cached) setBootstrap(cached);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    apiRequest<{ user: UserProfile | null }>('/api/auth/me')
      .then((res) => {
        if (res.user) {
          setUser(res.user);
        }
      })
      .catch(() => {})
      .finally(() => {
        fetchBootstrap();
      });
  }, [fetchBootstrap]);

  // Automatic offline queue sync when online returns
  useEffect(() => {
    if (!isOnline || !user) return;
    const queue = getOfflineQueue();
    if (queue.length === 0) return;

    setSyncingOffline(true);
    apiRequest<{ ok: boolean; applied: number }>('/api/sync', {
      method: 'POST',
      body: JSON.stringify({ actions: queue }),
    })
      .then((res) => {
        clearOfflineQueue();
        fetchBootstrap();
        if (res.applied > 0) {
          notify(
            lang === 'ar'
              ? `تمت مزامنة ${res.applied} من الإجراءات المحفوظة`
              : `Synced ${res.applied} offline action(s)`,
          );
        }
      })
      .catch(() => {})
      .finally(() => setSyncingOffline(false));
  }, [isOnline, user, fetchBootstrap, lang, notify]);

  const mediaItems = bootstrap?.mediaItems || [];
  const announcements = bootstrap?.announcements || [];
  const company = bootstrap?.company || DEFAULT_COMPANY;
  const settings = bootstrap?.settings || DEFAULT_SETTINGS;
  const vipPlans = bootstrap?.vipPlans || [];
  const creators = bootstrap?.creators || [];
  const communityPages = bootstrap?.communityPages || [];
  const oauthProviders = bootstrap?.oauthProviders || [];
  const favoriteIds = bootstrap?.userState.favoriteIds || [];
  const savedMediaIds = bootstrap?.userState.savedMediaIds || [];
  const historyMediaIds = bootstrap?.userState.historyMediaIds || [];
  const notifications = bootstrap?.userState.notifications || [];
  const followRequests = bootstrap?.userState.followRequests || [];

  const heroMedia = useMemo(() => {
    return (
      mediaItems.find((m) => m.id === settings.featuredHeroMediaId) ||
      mediaItems.find((m) => m.isFeatured) ||
      mediaItems[0] ||
      null
    );
  }, [mediaItems, settings.featuredHeroMediaId]);

  const handlePlayMedia = (
    item: MediaItem,
    queueList?: MediaItem[],
    nextEpisode?: UniverseItem | null,
    startPositionSec = 0,
  ) => {
    const fallbackQueue = mediaItems.filter((m) => m.category === item.category);
    const chosenQueue = queueList && queueList.length > 0 ? queueList : fallbackQueue;
    setPlayerQueue(chosenQueue.some((m) => m.id === item.id) ? chosenQueue : [item, ...chosenQueue]);
    setQueuedNextEpisode(nextEpisode ?? null);
    setResumePositionSec(isResumableMedia(item) ? Math.max(0, Math.floor(startPositionSec)) : 0);
    setActiveMedia(item);
    setPlayerExpanded(true);
    if (item.id && !item.id.startsWith('official-anthem-')) {
      apiRequest(`/api/media/${item.id}/view`, { method: 'POST' }).catch(() => {});
    }
  };

  const handleProgressChange = useCallback(
    (media: MediaItem, positionSec: number, durationSec: number) => {
      if (!isResumableMedia(media)) return;
      setContinueWatching((prev) => {
        const next = upsertContinueWatchingList(prev, media, positionSec, durationSec);
        saveLocalContinueWatching(next);
        return next;
      });
      if (user && media.id && !media.id.startsWith('official-anthem-')) {
        apiRequest(`/api/media/${media.id}/progress`, {
          method: 'POST',
          body: JSON.stringify({ progressSeconds: positionSec, durationSeconds: durationSec }),
        }).catch(() => {});
      }
    },
    [user],
  );

  const handleProgressComplete = useCallback(
    (media: MediaItem) => {
      setContinueWatching((prev) => {
        const next = removeFromContinueWatchingList(prev, media.id);
        saveLocalContinueWatching(next);
        return next;
      });
      if (user && media.id && !media.id.startsWith('official-anthem-')) {
        apiRequest(`/api/media/${media.id}/progress`, { method: 'DELETE' }).catch(() => {});
      }
    },
    [user],
  );

  const handleResumeContinueWatching = (entry: ContinueWatchingItem) => {
    const matched = mediaItems.find((m) => m.id === entry.mediaId);
    const mediaToPlay = matched || continueWatchingToMediaItem(entry);
    handlePlayMedia(mediaToPlay, undefined, null, entry.progressSeconds);
  };

  const handleRemoveContinueWatching = (mediaId: string) => {
    setContinueWatching((prev) => {
      const next = removeFromContinueWatchingList(prev, mediaId);
      saveLocalContinueWatching(next);
      return next;
    });
    if (user && mediaId && !mediaId.startsWith('official-anthem-')) {
      apiRequest(`/api/media/${mediaId}/progress`, { method: 'DELETE' }).catch(() => {});
    }
    notify(lang === 'ar' ? 'تمت الإزالة من متابعة المشاهدة' : 'Removed from Continue Watching');
  };

  const handlePlayUniverseItem = async (item: UniverseItem, nextEpisode?: UniverseItem | null) => {
    // Instant open: launch the player synchronously BEFORE any network request (never block on backend latency)
    const instantMedia = universeItemToMediaItem(item);
    handlePlayMedia(instantMedia, undefined, nextEpisode ?? null);
    // Register in the backend media bridge asynchronously for favorites/saved/history FKs without restarting playback
    apiRequest<{ mediaItem: MediaItem }>('/api/universe/play-bridge', {
      method: 'POST',
      body: JSON.stringify({ universeItemId: item.id }),
    }).catch(() => {});
  };

  const handlePlayAnthem = () => {
    const anthem = bootstrap?.officialAnthem;
    if (!anthem) return;
    const matchedDb = mediaItems.find((m) => m.id === 'oj-track-official-anthem' && m.streamUrl === anthem.audioOrVideoUrl);
    const anthemMedia: MediaItem = {
      id: matchedDb ? matchedDb.id : 'official-anthem-one-junubi',
      title: anthem.title,
      titleAr: anthem.titleAr,
      category: 'music',
      region: 'south_sudan',
      country: 'South Sudan',
      countryAr: 'جنوب السودان',
      language: 'en',
      artistOrHost: anthem.artist || 'ONE JUNUBI Sound Collective',
      description: anthem.summary,
      descriptionAr: anthem.summaryAr,
      streamUrl: anthem.audioOrVideoUrl,
      fallbackUrl: anthem.audioOrVideoUrl || 'https://onejunubi.com',
      youtubeId: anthem.youtubeId || '',
      playbackKind:
        anthem.playbackKind === 'youtube' ? 'youtube' : anthem.playbackKind === 'mp4' ? 'mp4' : 'audio',
      providerName: anthem.artist || 'ONE JUNUBI Sound Collective',
      isLive: false,
      isVip: false,
      isFeatured: true,
      isActive: true,
      viewsCount: 0,
      createdAt: anthem.updatedAt,
      permissionStatus: 'PLAYABLE',
      isDownloadable: anthem.isDownloadable,
      thumbnailUrl: anthem.posterUrl || '/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png',
    };
    handlePlayMedia(anthemMedia);
  };

  const handleShareBrand = (shareTitle: string) => {
    const url = window.location.origin;
    if (navigator.share) {
      navigator.share({ title: shareTitle, text: 'ONE JUNUBI — ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME', url }).catch(() => {});
      return;
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(`${shareTitle} — ${url}`).catch(() => {});
    }
    notify(lang === 'ar' ? 'تم نسخ رابط المشاركة' : 'Share link copied');
  };

  const currentQueueIndex = activeMedia ? playerQueue.findIndex((m) => m.id === activeMedia.id) : -1;
  const hasPrevQueue = currentQueueIndex > 0;
  const hasNextQueue = currentQueueIndex >= 0 && currentQueueIndex < playerQueue.length - 1;
  const handlePlayPrev = () => {
    if (hasPrevQueue) handlePlayMedia(playerQueue[currentQueueIndex - 1], playerQueue);
  };
  const handlePlayNext = () => {
    if (hasNextQueue) handlePlayMedia(playerQueue[currentQueueIndex + 1], playerQueue);
  };

  const handleToggleFavorite = async (mediaId: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!isOnline) {
      enqueueOfflineAction({ type: 'favorite', targetId: mediaId });
      notify(lang === 'ar' ? 'تم الحفظ للمزامنة عند عودة الإنترنت' : 'Queued offline — will sync when online');
      return;
    }
    try {
      await apiRequest(`/api/media/${mediaId}/favorite`, { method: 'POST' });
      await fetchBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update favorite');
    }
  };

  const handleToggleSaveMedia = async (mediaId: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!isOnline) {
      enqueueOfflineAction({ type: 'save_media', targetId: mediaId });
      notify(lang === 'ar' ? 'تم الحفظ للمزامنة عند عودة الإنترنت' : 'Queued offline — will sync when online');
      return;
    }
    try {
      await apiRequest('/api/social/save', {
        method: 'POST',
        body: JSON.stringify({ itemType: 'media', itemId: mediaId }),
      });
      await fetchBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save item');
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setMemorySessionToken(null);
    setUser(null);
    await fetchBootstrap();
    notify(lang === 'ar' ? 'تم تسجيل الخروج بنجاح' : 'Signed out');
  };

  const filterMediaByCategories = (cats: MediaCategory[] | null) => {
    return mediaItems.filter((item) => {
      if (cats && !cats.includes(item.category)) return false;
      if (regionFilter !== 'all' && item.region !== regionFilter) return false;
      if (countryFilter && item.country.toLowerCase() !== countryFilter.toLowerCase()) return false;
      return true;
    });
  };

  const navItems: { id: NavDestination; label: string; icon: React.ReactNode }[] = [
    { id: 'discover', label: t(lang, 'navDiscover'), icon: <Home className="w-4 h-4" /> },
    { id: 'trending', label: t(lang, 'navTrending'), icon: <Flame className="w-4 h-4" /> },
    { id: 'south_sudan', label: lang === 'ar' ? 'إعلام جنوب السودان' : 'South Sudan Media', icon: <Globe className="w-4 h-4 text-amber-500" /> },
    { id: 'tv', label: t(lang, 'navLiveTv'), icon: <Tv className="w-4 h-4" /> },
    { id: 'radio', label: t(lang, 'navRadio'), icon: <Radio className="w-4 h-4" /> },
    { id: 'cinema', label: t(lang, 'navCinema'), icon: <Film className="w-4 h-4" /> },
    { id: 'kids', label: t(lang, 'navKids'), icon: <Baby className="w-4 h-4" /> },
    { id: 'music', label: t(lang, 'navMusic'), icon: <Music className="w-4 h-4" /> },
    { id: 'artists', label: t(lang, 'navArtists'), icon: <Mic2 className="w-4 h-4" /> },
    { id: 'football', label: t(lang, 'navFootball'), icon: <Trophy className="w-4 h-4" /> },
    { id: 'sports', label: t(lang, 'navSports'), icon: <Compass className="w-4 h-4" /> },
    { id: 'youtube', label: t(lang, 'navYoutube'), icon: <PlaySquare className="w-4 h-4" /> },
    { id: 'company_social', label: t(lang, 'navCompanySocial'), icon: <Share2 className="w-4 h-4" /> },
    { id: 'news', label: t(lang, 'navNews'), icon: <Newspaper className="w-4 h-4" /> },
    { id: 'tech', label: t(lang, 'navTech'), icon: <Cpu className="w-4 h-4" /> },
    { id: 'business', label: t(lang, 'navBusiness'), icon: <Briefcase className="w-4 h-4" /> },
    { id: 'search', label: t(lang, 'navSearch'), icon: <Search className="w-4 h-4" /> },
    { id: 'community', label: t(lang, 'navCommunity'), icon: <Users className="w-4 h-4" /> },
    { id: 'saved', label: t(lang, 'navSaved'), icon: <Bookmark className="w-4 h-4" /> },
    { id: 'owner', label: t(lang, 'navOwner'), icon: <Shield className="w-4 h-4" /> },
  ];

  const renderMediaGrid = (items: MediaItem[], heading: string, subtitle?: string) => (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl md:text-2xl font-display font-bold text-slate-900 dark:text-white">
            {heading}
          </h2>
          {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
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
                setRegionFilter(reg);
                setCountryFilter('');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                regionFilter === reg && !countryFilter
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-amber-500/60'
              }`}
            >
              {regionLabel(lang, reg)}
            </button>
          ))}
        </div>
      </div>

      {countryFilter && (
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span>
            {lang === 'ar' ? 'تصفية حسب الدولة:' : 'Country filter:'} <strong>{countryFilter}</strong>
          </span>
          <button
            type="button"
            onClick={() => setCountryFilter('')}
            className="text-amber-600 dark:text-amber-400 underline"
          >
            {lang === 'ar' ? 'إزالة' : 'Clear'}
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-8 text-center text-sm text-slate-500">
          {t(lang, 'emptyMedia')}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              lang={lang}
              isFavorite={favoriteIds.includes(item.id)}
              isSaved={savedMediaIds.includes(item.id)}
              isPlaying={activeMedia?.id === item.id}
              onPlay={handlePlayMedia}
              onToggleFavorite={handleToggleFavorite}
              onToggleSave={handleToggleSaveMedia}
            />
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="min-h-screen overflow-x-clip flex flex-col bg-slate-50 dark:bg-[#0A0B0E] text-slate-900 dark:text-slate-100">
      {/* Offline & Sync Banners */}
      {!isOnline && (
        <div className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>{t(lang, 'offlineBanner')}</span>
        </div>
      )}
      {syncingOffline && (
        <div className="bg-emerald-600 text-white px-4 py-1.5 text-xs font-medium text-center">
          {t(lang, 'syncingBanner')}
        </div>
      )}

      {/* 3-Zone Top Header */}
      <header className="sticky top-0 z-30 h-14 px-4 md:px-6 bg-white/90 dark:bg-[#0A0B0E]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="md:hidden w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-center"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveNav('discover')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/Glossy_One_Junubi_Emblem__1__-_Copy_3d43bf28.png"
              alt="ONE JUNUBI"
              className="w-8 h-8 rounded-lg bg-black object-contain"
            />
            <span className="text-base font-display font-extrabold tracking-tight text-slate-900 dark:text-white">
              {t(lang, 'brandName')}
            </span>
          </button>
        </div>

        {/* Zone 2: Concise Primary Nav Links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          {(
            [
              { id: 'discover', label: t(lang, 'navDiscover') },
              { id: 'tv', label: t(lang, 'navLiveTv') },
              { id: 'football', label: t(lang, 'navFootball') },
              { id: 'news', label: t(lang, 'navNews') },
              { id: 'trending', label: t(lang, 'navTrending') },
            ] as const
          ).map((lnk) => (
            <button
              key={lnk.id}
              type="button"
              onClick={() => setActiveNav(lnk.id)}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 dark:hover:text-white ${
                activeNav === lnk.id
                  ? 'text-amber-600 dark:text-amber-400 font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              {lnk.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single Primary Account Action */}
        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <span>{user.displayName}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 hover:bg-amber-400"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{t(lang, 'signIn')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Layout: Desktop Left Sidebar + Content Viewport */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        {/* Desktop Broadcast Sidebar */}
        <aside className="hidden md:flex w-60 shrink-0 flex-col justify-between border-e border-slate-200 dark:border-slate-800/80 p-4 gap-6">
          <div className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  activeNav === item.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#13151C]'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>

          <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSmartTvOpen(true)}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#13151C] hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <Monitor className="w-4 h-4 text-amber-500" />
              <span>{t(lang, 'smartTvMode')}</span>
            </button>
            <button
              type="button"
              onClick={() => setInstallModalOpen(true)}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#13151C] hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="w-4 h-4 text-amber-500" />
              <span>{isInstalled ? (lang === 'ar' ? 'التطبيق مثبت' : 'App Installed') : t(lang, 'navInstall')}</span>
            </button>
            {user && (
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10"
              >
                <LogOut className="w-4 h-4" />
                <span>{t(lang, 'signOut')}</span>
              </button>
            )}
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div className="w-72 bg-white dark:bg-[#13151C] h-full p-4 flex flex-col justify-between border-e border-slate-200 dark:border-slate-800 overflow-y-auto">
              <div>
                <div className="flex items-center justify-between pb-4 mb-3 border-b border-slate-200 dark:border-slate-800">
                  <span className="font-display font-bold text-base">{t(lang, 'brandName')}</span>
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(false)}
                    aria-label="Close menu"
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1">
                  {navItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveNav(item.id);
                        setMobileDrawerOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium ${
                        activeNav === item.id ? 'bg-amber-500 text-slate-950 font-semibold' : ''
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    setSmartTvOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
                >
                  <Monitor className="w-4 h-4 text-amber-500" />
                  {t(lang, 'smartTvMode')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    setInstallModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
                >
                  <Download className="w-4 h-4 text-amber-500" />
                  {t(lang, 'navInstall')}
                </button>
                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      handleLogout();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-red-500 text-xs font-semibold"
                  >
                    <LogOut className="w-4 h-4" />
                    {t(lang, 'signOut')}
                  </button>
                )}
              </div>
            </div>
            <div className="flex-1 bg-black/50" onClick={() => setMobileDrawerOpen(false)} />
          </div>
        )}

        {/* Main Workspace Viewport */}
        <main className="flex-1 min-w-0 p-4 md:p-6 pb-28 space-y-8">
          {/* Workspace Toolbar: Search, Language Toggle, Theme Toggle, Quick Install */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800/80">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setActiveNav('search');
              }}
              className="relative flex-1 min-w-[220px] max-w-xl flex items-center"
            >
              <Search className="w-4 h-4 text-slate-400 absolute start-3 pointer-events-none" />
              <input
                type="search"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder={t(lang, 'searchPlaceholder')}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] ps-9 pe-20 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
              <button
                type="submit"
                className="absolute end-1.5 px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-semibold"
              >
                {lang === 'ar' ? 'بحث' : 'Search'}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setLowDataMode((v) => !v);
                  notify(
                    !lowDataMode
                      ? lang === 'ar'
                        ? 'تم تفعيل وضع توفير البيانات'
                        : 'Low-Data / Lite Mode enabled'
                      : lang === 'ar'
                        ? 'تم إيقاف وضع توفير البيانات'
                        : 'Standard HD thumbnails restored',
                  );
                }}
                aria-pressed={lowDataMode}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  lowDataMode
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] hover:border-amber-500/60'
                }`}
              >
                <Zap className={`w-3.5 h-3.5 ${lowDataMode ? 'text-emerald-500' : 'text-amber-500'}`} />
                <span className="hidden sm:inline">{lowDataMode ? t(lang, 'lowDataActive') : t(lang, 'lowDataMode')}</span>
              </button>

              <button
                type="button"
                onClick={() => setLang((l) => (l === 'en' ? 'ar' : 'en'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] text-xs font-semibold hover:border-amber-500/60"
              >
                <Globe className="w-3.5 h-3.5 text-amber-500" />
                <span>{t(lang, 'languageSwitch')}</span>
              </button>

              <button
                type="button"
                onClick={() => setTheme((tm) => (tm === 'dark' ? 'light' : 'dark'))}
                aria-label={theme === 'dark' ? t(lang, 'themeLight') : t(lang, 'themeDark')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] text-xs font-semibold hover:border-amber-500/60"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-700" />}
                <span className="hidden sm:inline">{theme === 'dark' ? t(lang, 'themeLight') : t(lang, 'themeDark')}</span>
              </button>

              {(isInstallable || !isInstalled) && (
                <button
                  type="button"
                  onClick={() => setInstallModalOpen(true)}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] text-xs font-semibold hover:border-amber-500/60"
                >
                  <Download className="w-3.5 h-3.5 text-amber-500" />
                  <span>{t(lang, 'navInstall')}</span>
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-12 text-center text-sm text-slate-500">
              {t(lang, 'loading')}
            </div>
          ) : (
            <>
              {activeNav === 'discover' && (
                <div className="space-y-8">
                  {/* Announcements Banner */}
                  {settings.showAnnouncementsBar && announcements.length > 0 && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-display font-bold text-amber-700 dark:text-amber-300">
                          {lang === 'ar' ? announcements[0].titleAr : announcements[0].title}
                        </p>
                        <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2">
                          {lang === 'ar' ? announcements[0].bodyAr : announcements[0].body}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (announcements[0].imageUrl || announcements[0].linkUrl) {
                            setContactModalOpen(true);
                          } else {
                            setActiveNav('community');
                          }
                        }}
                        className="text-xs font-semibold text-amber-700 dark:text-amber-300 underline shrink-0"
                      >
                        {announcements[0].imageUrl || announcements[0].linkUrl
                          ? lang === 'ar'
                            ? 'تواصل واحجز'
                            : 'Book / Contact'
                          : t(lang, 'navCommunity')}
                      </button>
                    </div>
                  )}

                  {/* Hero Broadcast Anchor */}
                  {heroMedia && (
                    <section className="rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 grid grid-cols-1 lg:grid-cols-12 items-stretch">
                      <div className="lg:col-span-7 p-6 md:p-8 flex flex-col justify-between gap-6 bg-gradient-to-br from-[#0A0B0E] via-[#13151C] to-[#1A1214]">
                        <div className="space-y-3">
                          <p className="text-xs font-semibold tracking-wide text-amber-400">
                            {lang === 'ar' ? company.sloganAr : company.sloganEn}
                          </p>
                          <h1 className="text-2xl md:text-4xl font-display font-extrabold text-white leading-tight">
                            {lang === 'ar' ? heroMedia.titleAr : heroMedia.title}
                          </h1>
                          <p className="text-sm text-slate-300 max-w-xl">
                            {lang === 'ar' ? heroMedia.descriptionAr : heroMedia.description}
                          </p>
                          <p className="text-xs text-slate-400">
                            {categoryLabel(lang, heroMedia.category)} · {lang === 'ar' ? heroMedia.countryAr : heroMedia.country} · {heroMedia.providerName}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handlePlayMedia(heroMedia)}
                            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm hover:bg-amber-400 transition-colors"
                          >
                            <Play className="w-4 h-4 fill-current" />
                            {t(lang, 'watchNow')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveNav('tv')}
                            className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-white/10 text-white font-semibold text-sm hover:bg-white/15 transition-colors"
                          >
                            <Compass className="w-4 h-4 text-amber-400" />
                            {t(lang, 'worldwideDirectories')}
                          </button>
                        </div>
                      </div>

                      <div className="lg:col-span-5 min-h-[220px]">
                        <UniverseThumbnail
                          src={heroMedia.thumbnailUrl}
                          alt={lang === 'ar' ? heroMedia.titleAr : heroMedia.title}
                          title={lang === 'ar' ? heroMedia.titleAr : heroMedia.title}
                          category={heroMedia.category}
                          region={heroMedia.region}
                          providerName={heroMedia.providerName}
                          country={lang === 'ar' ? heroMedia.countryAr : heroMedia.country}
                          isLive={heroMedia.isLive}
                          lowDataMode={lowDataMode}
                          priority
                          className="w-full h-full min-h-[240px]"
                        />
                      </div>
                    </section>
                  )}

                  <ContinueWatchingShelf
                    items={continueWatching}
                    lang={lang}
                    lowDataMode={lowDataMode}
                    onResume={handleResumeContinueWatching}
                    onRemove={handleRemoveContinueWatching}
                  />

                  <LiveStatsBar
                    lang={lang}
                    onSelectCategory={(key) => {
                      if (key === 'tv' || key === 'radio' || key === 'cinema' || key === 'artists') {
                        setActiveNav(key);
                      }
                    }}
                  />

                  {/* Official Brand Banners Carousel (4 supplied ONE JUNUBI hero banners) */}
                  <OfficialShowcaseCarousel
                    lang={lang}
                    onNavigate={(target) => setActiveNav(target)}
                    onShare={handleShareBrand}
                  />

                  {/* Official ONE JUNUBI Anthem Showcase */}
                  {bootstrap?.officialAnthem && (
                    <section className="rounded-2xl border border-amber-500/30 bg-gradient-to-r from-[#13151C] via-[#1B1712] to-[#13151C] p-4 sm:p-5 text-white flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <img
                          src={
                            bootstrap.officialAnthem.posterUrl ||
                            '/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png'
                          }
                          alt="ONE JUNUBI Official Anthem"
                          className="w-16 h-12 rounded-xl bg-black object-cover shrink-0 border border-amber-500/40"
                        />
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                            {lang === 'ar' ? 'النشيد الرسمي والهوية الصوتية' : 'Official Brand Anthem'}
                          </p>
                          <h2 className="font-display font-bold text-sm sm:text-base truncate">
                            {lang === 'ar' ? bootstrap.officialAnthem.titleAr : bootstrap.officialAnthem.title}
                          </h2>
                          <p className="text-xs text-slate-300 truncate">
                            {bootstrap.officialAnthem.artist} · {lang === 'ar' ? bootstrap.officialAnthem.summaryAr : bootstrap.officialAnthem.summary}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handlePlayAnthem}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs hover:bg-amber-400"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {lang === 'ar' ? 'تشغيل النشيد الرسمي' : 'Play Official Anthem'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShareBrand(lang === 'ar' ? bootstrap.officialAnthem!.titleAr : bootstrap.officialAnthem!.title)}
                          aria-label={lang === 'ar' ? 'مشاركة النشيد الرسمي' : 'Share Official Anthem'}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 text-white text-xs font-semibold hover:bg-white/20"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveNav('company_social')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 text-white text-xs font-semibold hover:bg-white/20"
                        >
                          {t(lang, 'navCompanySocial')}
                        </button>
                      </div>
                    </section>
                  )}

                  {/* Quick Category Navigation Cards */}
                  <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
                    {(
                      [
                        { id: 'tv', label: t(lang, 'navLiveTv'), icon: <Tv className="w-5 h-5 text-amber-500" /> },
                        { id: 'radio', label: t(lang, 'navRadio'), icon: <Radio className="w-5 h-5 text-amber-500" /> },
                        { id: 'cinema', label: t(lang, 'navCinema'), icon: <Film className="w-5 h-5 text-amber-500" /> },
                        { id: 'kids', label: t(lang, 'navKids'), icon: <Baby className="w-5 h-5 text-emerald-500" /> },
                        { id: 'music', label: t(lang, 'navMusic'), icon: <Music className="w-5 h-5 text-amber-500" /> },
                        { id: 'artists', label: t(lang, 'navArtists'), icon: <Mic2 className="w-5 h-5 text-rose-500" /> },
                        { id: 'football', label: t(lang, 'navFootball'), icon: <Trophy className="w-5 h-5 text-emerald-500" /> },
                        { id: 'company_social', label: t(lang, 'navCompanySocial'), icon: <Share2 className="w-5 h-5 text-amber-500" /> },
                        { id: 'youtube', label: t(lang, 'navYoutube'), icon: <PlaySquare className="w-5 h-5 text-red-500" /> },
                        { id: 'news', label: t(lang, 'navNews'), icon: <Newspaper className="w-5 h-5 text-sky-500" /> },
                        { id: 'tech', label: t(lang, 'navTech'), icon: <Cpu className="w-5 h-5 text-violet-500" /> },
                        { id: 'business', label: t(lang, 'navBusiness'), icon: <Briefcase className="w-5 h-5 text-amber-500" /> },
                        { id: 'sports', label: t(lang, 'navSports'), icon: <Compass className="w-5 h-5 text-emerald-500" /> },
                        { id: 'trending', label: t(lang, 'navTrending'), icon: <Flame className="w-5 h-5 text-orange-500" /> },
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setActiveNav(cat.id)}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-4 flex flex-col items-start gap-2.5 hover:border-amber-500 transition-colors text-start"
                      >
                        {cat.icon}
                        <span className="text-xs font-display font-semibold text-slate-900 dark:text-white">
                          {cat.label}
                        </span>
                      </button>
                    ))}
                  </section>

                  {/* Official Promo & Service Banners (DB-backed announcements with supplied PNG posters) */}
                  <OfficialPromosGrid
                    lang={lang}
                    announcements={announcements}
                    onOpenContact={() => setContactModalOpen(true)}
                    onShare={handleShareBrand}
                  />

                  {renderMediaGrid(
                    filterMediaByCategories(null),
                    t(lang, 'worldwideDirectories'),
                    lang === 'ar'
                      ? 'تلفزيون مباشر، إذاعات عالمية، سينما، موسيقى، بودكاست، رياضة وقنوات يوتيوب الرسمية'
                      : 'Live TV, Worldwide Radio, Cinema, Music, Podcasts, Sports & Official YouTube Broadcasts',
                  )}
                </div>
              )}

              {activeNav === 'trending' && (
                <UniverseBrowserView
                  mode="trending"
                  lang={lang}
                  lowDataMode={lowDataMode}
                  onPlayUniverseItem={handlePlayUniverseItem}
                />
              )}

              {activeNav === 'tv' && (
                <div className="space-y-10">
                  {renderMediaGrid(
                    filterMediaByCategories(['tv', 'news']),
                    t(lang, 'navLiveTv'),
                    lang === 'ar' ? 'قنوات التلفزيون والأخبار العالمية' : 'Verified Worldwide Live Television & News Networks',
                  )}
                  <UniverseBrowserView
                    mode="tv"
                    lang={lang}
                    lowDataMode={lowDataMode}
                    onPlayUniverseItem={handlePlayUniverseItem}
                  />
                </div>
              )}

              {activeNav === 'radio' && (
                <div className="space-y-10">
                  {renderMediaGrid(
                    filterMediaByCategories(['radio']),
                    t(lang, 'navRadio'),
                    lang === 'ar' ? 'بث إذاعي عالمي مباشر' : 'Live Worldwide Radio Broadcasts',
                  )}
                  <UniverseBrowserView
                    mode="radio"
                    lang={lang}
                    lowDataMode={lowDataMode}
                    onPlayUniverseItem={handlePlayUniverseItem}
                  />
                </div>
              )}

              {activeNav === 'cinema' && (
                <div className="space-y-10">
                  {renderMediaGrid(
                    filterMediaByCategories(['movie', 'series']),
                    t(lang, 'navCinema'),
                    lang === 'ar' ? 'أفلام ومسلسلات وعروض مرخصة' : 'Authorized Open Cinema, Features & Series',
                  )}
                  <UniverseBrowserView
                    mode="cinema"
                    lang={lang}
                    lowDataMode={lowDataMode}
                    onPlayUniverseItem={handlePlayUniverseItem}
                  />
                </div>
              )}

              {activeNav === 'kids' && (
                <UniverseBrowserView
                  mode="kids"
                  lang={lang}
                  lowDataMode={lowDataMode}
                  onPlayUniverseItem={handlePlayUniverseItem}
                />
              )}

              {activeNav === 'music' && (
                <div className="space-y-10">
                  {bootstrap?.officialAnthem && (
                    <section className="rounded-2xl overflow-hidden border border-amber-500/30 bg-slate-950 grid grid-cols-1 md:grid-cols-12 items-center">
                      <div className="md:col-span-5 bg-black">
                        <img
                          src={bootstrap.officialAnthem.posterUrl || '/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png'}
                          alt="ONE JUNUBI Official Sound"
                          className="w-full aspect-[1536/1024] object-cover"
                        />
                      </div>
                      <div className="md:col-span-7 p-6 space-y-3 text-white">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                          {lang === 'ar' ? 'المجموعة الصوتية الرسمية · 6 مقاطع أصلية' : 'Official ONE JUNUBI Sound Collection · 6 Original Masters'}
                        </p>
                        <h2 className="text-2xl font-display font-extrabold">
                          {lang === 'ar' ? bootstrap.officialAnthem.titleAr : bootstrap.officialAnthem.title}
                        </h2>
                        <p className="text-sm text-slate-300">
                          {lang === 'ar' ? bootstrap.officialAnthem.summaryAr : bootstrap.officialAnthem.summary}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const officialTracks = mediaItems.filter((m) => m.id.startsWith('oj-track-'));
                              if (officialTracks.length > 0) handlePlayMedia(officialTracks[0], officialTracks);
                              else handlePlayAnthem();
                            }}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                          >
                            <Play className="w-4 h-4 fill-current" />
                            {lang === 'ar' ? 'تشغيل القائمة الرسمية' : 'Play Official Collection'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleShareBrand(lang === 'ar' ? 'المجموعة الصوتية الرسمية لـ ONE JUNUBI' : 'ONE JUNUBI Official Sound Collection')}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 text-white text-xs font-semibold hover:bg-white/20"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            {lang === 'ar' ? 'مشاركة' : 'Share'}
                          </button>
                        </div>
                      </div>
                    </section>
                  )}
                  {renderMediaGrid(
                    filterMediaByCategories(['music', 'podcast']),
                    t(lang, 'navMusic'),
                    lang === 'ar' ? 'الأناشيد والموسيقى الأصلية لـ ONE JUNUBI وبرامج البودكاست' : 'Official ONE JUNUBI Original Tracks, Global Music Streams & Podcasts',
                  )}
                  <UniverseBrowserView
                    mode="music"
                    lang={lang}
                    lowDataMode={lowDataMode}
                    onPlayUniverseItem={handlePlayUniverseItem}
                  />
                </div>
              )}

              {activeNav === 'artists' && (
                <ArtistsHubView
                  lang={lang}
                  onPlayUniverseItem={handlePlayUniverseItem}
                />
              )}

              {activeNav === 'football' && (
                <SportsUniverseView
                  mode="football"
                  lang={lang}
                  user={user}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onNotify={notify}
                  onPlayUniverseItem={handlePlayUniverseItem}
                />
              )}

              {activeNav === 'sports' && (
                <div className="space-y-10">
                  <SportsUniverseView
                    mode="sports"
                    lang={lang}
                    user={user}
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onNotify={notify}
                    onPlayUniverseItem={handlePlayUniverseItem}
                  />
                  {renderMediaGrid(
                    filterMediaByCategories(['sports', 'event']),
                    t(lang, 'navSports'),
                    lang === 'ar' ? 'بث الرياضة والفعاليات الحية العالمية' : 'Live Global Sports & Cultural Events Broadcasts',
                  )}
                </div>
              )}

              {activeNav === 'youtube' && (
                <div className="space-y-10">
                  {renderMediaGrid(
                    filterMediaByCategories(['youtube_channel', 'youtube_video']),
                    t(lang, 'navYoutube'),
                    lang === 'ar' ? 'قنوات وفيديوهات يوتيوب الرسمية' : 'Official YouTube Channels & Videos with External Fallback',
                  )}
                  <UniverseBrowserView
                    mode="video"
                    lang={lang}
                    lowDataMode={lowDataMode}
                    onPlayUniverseItem={handlePlayUniverseItem}
                  />
                </div>
              )}

              {activeNav === 'company_social' && (
                <CompanySocialHubView
                  lang={lang}
                  lowDataMode={lowDataMode}
                  officialAnthem={bootstrap?.officialAnthem}
                  onPlayAnthem={handlePlayAnthem}
                  onPlayUniverseItem={handlePlayUniverseItem}
                />
              )}

              {activeNav === 'south_sudan' && (
                <SouthSudanHubView
                  lang={lang}
                  onPlayMedia={handlePlayMedia}
                />
              )}

              {activeNav === 'news' && (
                <UniverseBrowserView
                  mode="news"
                  lang={lang}
                  lowDataMode={lowDataMode}
                  onPlayUniverseItem={handlePlayUniverseItem}
                />
              )}

              {activeNav === 'tech' && (
                <UniverseBrowserView
                  mode="tech"
                  lang={lang}
                  lowDataMode={lowDataMode}
                  onPlayUniverseItem={handlePlayUniverseItem}
                />
              )}

              {activeNav === 'business' && (
                <UniverseBrowserView
                  mode="business"
                  lang={lang}
                  lowDataMode={lowDataMode}
                  onPlayUniverseItem={handlePlayUniverseItem}
                />
              )}

              {activeNav === 'search' && (
                <SearchDiscoveryView
                  lang={lang}
                  initialQuery={quickSearch}
                  lowDataMode={lowDataMode}
                  mediaItems={mediaItems}
                  creators={creators}
                  communityPages={communityPages}
                  favoriteIds={favoriteIds}
                  savedMediaIds={savedMediaIds}
                  activeMediaId={activeMedia?.id || null}
                  onPlayMedia={handlePlayMedia}
                  onPlayUniverseItem={handlePlayUniverseItem}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleSaveMedia={handleToggleSaveMedia}
                  onJumpToCountry={(reg, country) => {
                    setRegionFilter(reg);
                    setCountryFilter(country);
                    setActiveNav('discover');
                  }}
                  onJumpToCommunity={() => setActiveNav('community')}
                  onJumpToArtists={() => setActiveNav('artists')}
                />
              )}

              {activeNav === 'community' && (
                <SocialCommunityView
                  lang={lang}
                  user={user}
                  creators={creators}
                  communityPages={communityPages}
                  notifications={notifications}
                  followRequests={followRequests}
                  onRefreshBootstrap={fetchBootstrap}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onNotify={notify}
                />
              )}

              {activeNav === 'saved' && (
                <div className="space-y-8">
                  <ContinueWatchingShelf
                    items={continueWatching}
                    lang={lang}
                    lowDataMode={lowDataMode}
                    onResume={handleResumeContinueWatching}
                    onRemove={handleRemoveContinueWatching}
                  />
                  <section className="space-y-4">
                    <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                      {t(lang, 'favourites')}
                    </h2>
                    {renderMediaGrid(
                      mediaItems.filter((m) => favoriteIds.includes(m.id)),
                      lang === 'ar' ? 'القنوات والوسائط المفضلة' : 'Your Favorite Channels & Media',
                    )}
                  </section>

                  <section className="space-y-4">
                    <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                      {t(lang, 'savedItems')}
                    </h2>
                    {mediaItems.filter((m) => savedMediaIds.includes(m.id)).length === 0 ? (
                      <p className="text-sm text-slate-500">
                        {lang === 'ar' ? 'لا توجد عناصر محفوظة بعد.' : 'No privately saved media items yet.'}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {mediaItems
                          .filter((m) => savedMediaIds.includes(m.id))
                          .map((item) => (
                            <MediaCard
                              key={item.id}
                              item={item}
                              lang={lang}
                              isFavorite={favoriteIds.includes(item.id)}
                              isSaved={true}
                              isPlaying={activeMedia?.id === item.id}
                              onPlay={handlePlayMedia}
                              onToggleFavorite={handleToggleFavorite}
                              onToggleSave={handleToggleSaveMedia}
                            />
                          ))}
                      </div>
                    )}
                  </section>

                  <section className="space-y-3">
                    <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                      {t(lang, 'recentPlayed')}
                    </h2>
                    {historyMediaIds.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        {lang === 'ar' ? 'سجل المشاهدة فارغ.' : 'Your viewing & listening history is empty.'}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {historyMediaIds
                          .map((hid) => mediaItems.find((m) => m.id === hid))
                          .filter((m): m is MediaItem => Boolean(m))
                          .slice(0, 6)
                          .map((item, idx) => (
                            <MediaCard
                              key={`${item.id}-${idx}`}
                              item={item}
                              lang={lang}
                              isFavorite={favoriteIds.includes(item.id)}
                              isSaved={savedMediaIds.includes(item.id)}
                              isPlaying={activeMedia?.id === item.id}
                              onPlay={handlePlayMedia}
                              onToggleFavorite={handleToggleFavorite}
                              onToggleSave={handleToggleSaveMedia}
                            />
                          ))}
                      </div>
                    )}
                  </section>

                  {/* VIP Membership Plans */}
                  {vipPlans.length > 0 && (
                    <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                      <div>
                        <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <Crown className="w-5 h-5 text-amber-500" />
                          {lang === 'ar' ? 'خطط العضوية و VIP' : 'Membership & VIP Plans'}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {lang === 'ar'
                            ? 'الدفع الإلكتروني غير مفعّل في هذا الإصدار. تُمنح صلاحيات VIP كمعاينة أو عبر تفعيل المالك مباشرة.'
                            : 'Online card payment checkout is not enabled in this release. VIP access is preview-only or granted directly by the platform owner.'}
                        </p>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {vipPlans.map((plan) => (
                          <div
                            key={plan.id}
                            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-5 space-y-3"
                          >
                            <div className="flex items-center justify-between">
                              <h3 className="font-display font-bold text-base">
                                {lang === 'ar' ? plan.nameAr : plan.name}
                              </h3>
                              <span className="font-mono text-sm font-bold text-amber-500">{plan.priceLabel}</span>
                            </div>
                            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                              {plan.features.map((feat) => (
                                <li key={feat}>• {feat}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}

              {activeNav === 'owner' && (
                <OwnerDashboardView
                  lang={lang}
                  user={user}
                  ownerClaimed={bootstrap?.ownerClaimed ?? false}
                  ownerPasscodeConfigured={bootstrap?.ownerPasscodeConfigured ?? false}
                  settings={settings}
                  company={company}
                  onUserUpdated={(u) => setUser(u)}
                  onRefreshBootstrap={fetchBootstrap}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onNotify={notify}
                />
              )}
            </>
          )}

          {/* Clean Footer */}
          <footer className="pt-8 mt-12 border-t border-slate-200 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-display font-bold text-slate-700 dark:text-slate-200">
                {company.platformName} — {lang === 'ar' ? company.sloganAr : company.sloganEn}
              </p>
              <p>{lang === 'ar' ? company.aboutAr : company.aboutEn}</p>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{company.copyrightText}</span>
                <span aria-hidden="true">·</span>
                <span>{company.headquarters}</span>
                <span aria-hidden="true">·</span>
                <a href={`mailto:${company.contactEmail}`} className="hover:text-amber-500 underline-offset-2 hover:underline">
                  {company.contactEmail}
                </a>
                <span aria-hidden="true">·</span>
                <a
                  href={`tel:${(company.contactPhone || '+201149483721').replace(/\s+/g, '')}`}
                  className="hover:text-amber-500 underline-offset-2 hover:underline"
                >
                  {lang === 'ar' ? 'هاتف / واتساب:' : 'Phone / WhatsApp:'} {company.contactPhone || '+20 114 948 3721'}
                </a>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => setContactModalOpen(true)}
                className="hover:text-amber-500 font-medium flex items-center gap-1"
              >
                <Mail className="w-3.5 h-3.5" />
                {t(lang, 'contactUs')}
              </button>
              <button type="button" onClick={() => setInstallModalOpen(true)} className="hover:text-amber-500 font-medium">
                {t(lang, 'navInstall')}
              </button>
              <button type="button" onClick={() => setSmartTvOpen(true)} className="hover:text-amber-500 font-medium">
                {t(lang, 'smartTvMode')}
              </button>
              <button type="button" onClick={() => setActiveNav('owner')} className="hover:text-amber-500 font-medium flex items-center gap-1">
                <HardDrive className="w-3.5 h-3.5" />
                {t(lang, 'navOwner')}
              </button>
              <a href="/privacy.html" target="_blank" rel="noopener noreferrer" className="hover:text-amber-500 font-medium">
                {lang === 'ar' ? 'الخصوصية' : 'Privacy'}
              </a>
              <a href="/terms.html" target="_blank" rel="noopener noreferrer" className="hover:text-amber-500 font-medium">
                {lang === 'ar' ? 'الشروط' : 'Terms'}
              </a>
            </div>
          </footer>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (<= 15% mobile height) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 dark:bg-[#0A0B0E]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {(
          [
            { id: 'discover', label: t(lang, 'navDiscover'), icon: <Home className="w-5 h-5" /> },
            { id: 'tv', label: t(lang, 'navLiveTv'), icon: <Tv className="w-5 h-5" /> },
            { id: 'search', label: lang === 'ar' ? 'بحث' : 'Search', icon: <Search className="w-5 h-5" /> },
            { id: 'community', label: t(lang, 'navCommunity'), icon: <Users className="w-5 h-5" /> },
            { id: 'saved', label: lang === 'ar' ? 'محفوظ' : 'Saved', icon: <Bookmark className="w-5 h-5" /> },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveNav(tab.id)}
            className={`flex flex-col items-center justify-center gap-0.5 h-full ${
              activeNav === tab.id ? 'text-amber-500 font-semibold' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {tab.icon}
            <span className="text-[10px] truncate max-w-[64px]">{tab.label}</span>
          </button>
        ))}
      </nav>

      {/* Unified Media Player */}
      <UnifiedMediaPlayer
        media={activeMedia}
        lang={lang}
        user={user}
        isFavorite={activeMedia ? favoriteIds.includes(activeMedia.id) : false}
        isSaved={activeMedia ? savedMediaIds.includes(activeMedia.id) : false}
        expanded={playerExpanded}
        lowDataMode={lowDataMode}
        hasPrev={hasPrevQueue}
        hasNext={hasNextQueue}
        nextEpisodeLabel={queuedNextEpisode ? (lang === 'ar' ? queuedNextEpisode.titleAr : queuedNextEpisode.title) : undefined}
        onPlayPrev={handlePlayPrev}
        onPlayNext={handlePlayNext}
        onNextEpisode={queuedNextEpisode ? () => handlePlayUniverseItem(queuedNextEpisode) : undefined}
        onBackToLibrary={() => setPlayerExpanded(false)}
        onSetExpanded={setPlayerExpanded}
        onClose={() => {
          setActiveMedia(null);
          setQueuedNextEpisode(null);
          setResumePositionSec(0);
          setPlayerExpanded(false);
        }}
        onToggleFavorite={handleToggleFavorite}
        onToggleSave={handleToggleSaveMedia}
        initialPositionSeconds={resumePositionSec}
        onProgressChange={handleProgressChange}
        onProgressComplete={handleProgressComplete}
        onNotify={notify}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      {/* Smart TV Mode */}
      <SmartTVMode
        open={smartTvOpen}
        lang={lang}
        mediaItems={mediaItems}
        onPlayMedia={(item) => {
          handlePlayMedia(item);
        }}
        onExit={() => setSmartTvOpen(false)}
      />

      {/* Modals */}
      <AuthModal
        open={authModalOpen}
        lang={lang}
        oauthProviders={oauthProviders}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          fetchBootstrap();
        }}
      />

      <ProfileSettingsModal
        open={profileModalOpen}
        user={user}
        lang={lang}
        theme={theme}
        onClose={() => setProfileModalOpen(false)}
        onUpdated={(u) => {
          setUser(u);
          fetchBootstrap();
        }}
        onThemeChange={setTheme}
        onLangChange={setLang}
      />

      <InstallCenterModal
        open={installModalOpen}
        lang={lang}
        onClose={() => setInstallModalOpen(false)}
        onEnterSmartTV={() => setSmartTvOpen(true)}
      />

      <ContactModal
        open={contactModalOpen}
        lang={lang}
        user={user}
        company={company}
        onClose={() => setContactModalOpen(false)}
        onNotify={notify}
      />

      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-16 end-4 z-50 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 px-4 py-2.5 text-xs font-semibold shadow-xl border border-slate-700 dark:border-slate-200 max-w-sm"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
