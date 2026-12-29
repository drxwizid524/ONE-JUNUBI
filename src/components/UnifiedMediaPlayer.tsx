import Hls from 'hls.js';
import {
  Activity,
  ArrowLeft,
  Bookmark,
  Captions,
  Cast,
  Check,
  Download,
  ExternalLink,
  Gauge,
  Heart,
  Info,
  Languages,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  Share2,
  SlidersHorizontal,
  SkipBack,
  SkipForward,
  Square,
  Tv,
  Volume2,
  VolumeX,
  Wifi,
  X,
  ZoomIn,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { categoryLabel, t } from '../i18n/translations.ts';
import { FAULT_LAYER_LABELS } from '../shared/mediaAudit.ts';
import { buildYouTubeEmbedUrl } from '../shared/searchAndMedia.ts';
import {
  MAX_AUTO_RECOVERIES,
  buildQualityOptions,
  createOptimalHlsConfig,
  detectStreamFormat,
  extractOriginSafe,
  formatBitrateLabel,
  formatDurationCompact,
  formatFrameRateLabel,
  formatVideoRangeLabel,
  getReconnectBackoffMs,
  getResolutionTierLabel,
  pickDataSaverCapLevel,
  type ParsedQualityOption,
} from '../shared/streamingEngine.ts';
import type { CommentItem, FaultLayer, LanguageCode, MediaItem, UserProfile } from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';
import {
  COMPLETED_PERCENT_THRESHOLD,
  MIN_RESUME_SECONDS,
  computeProgressPercent,
  formatResumeTime,
  isResumableMedia,
} from '../utils/continueWatching.ts';
import { MediaArtwork, UniverseThumbnail } from './MediaArtwork.tsx';

interface UnifiedMediaPlayerProps {
  media: MediaItem | null;
  lang: LanguageCode;
  user: UserProfile | null;
  isFavorite: boolean;
  isSaved: boolean;
  expanded: boolean;
  lowDataMode?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
  nextEpisodeLabel?: string;
  onPlayPrev?: () => void;
  onPlayNext?: () => void;
  onNextEpisode?: () => void;
  onBackToLibrary?: () => void;
  onSetExpanded: (val: boolean) => void;
  onClose: () => void;
  onToggleFavorite: (id: string) => void;
  onToggleSave: (id: string) => void;
  initialPositionSeconds?: number;
  onProgressChange?: (media: MediaItem, positionSec: number, durationSec: number) => void;
  onProgressComplete?: (media: MediaItem) => void;
  onNotify: (msg: string) => void;
  onOpenAuth: () => void;
}

interface TrackChoice {
  id: number;
  label: string;
  lang: string;
}

export const UnifiedMediaPlayer: React.FC<UnifiedMediaPlayerProps> = ({
  media,
  lang,
  user,
  isFavorite,
  isSaved,
  expanded,
  lowDataMode = false,
  hasPrev = false,
  hasNext = false,
  nextEpisodeLabel,
  onPlayPrev,
  onPlayNext,
  onNextEpisode,
  onBackToLibrary,
  onSetExpanded,
  onClose,
  onToggleFavorite,
  onToggleSave,
  initialPositionSeconds = 0,
  onProgressChange,
  onProgressComplete,
  onNotify,
  onOpenAuth,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const waitingTimerRef = useRef<number | null>(null);
  const recoveryTimerRef = useRef<number | null>(null);
  const autoRecoveryCountRef = useRef<number>(0);
  const hasPlayedOnceRef = useRef<boolean>(false);
  const interruptionCountRef = useRef<number>(0);
  const startupTimeRef = useRef<number | null>(null);
  const connectStartedRef = useRef<number>(0);
  const reportedKeyRef = useRef<string>('');
  const localDataSaverRef = useRef<boolean>(lowDataMode);
  const hasAppliedResumeRef = useRef<boolean>(false);
  const lastReportedSecRef = useRef<number>(-1);
  const latestMediaRef = useRef<MediaItem | null>(media);
  const latestProgressCbRef = useRef(onProgressChange);
  const latestCompleteCbRef = useRef(onProgressComplete);
  latestMediaRef.current = media;
  latestProgressCbRef.current = onProgressChange;
  latestCompleteCbRef.current = onProgressComplete;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reconnectCount, setReconnectCount] = useState(0);
  const [useYoutubeFallback, setUseYoutubeFallback] = useState(false);
  const [useAltStream, setUseAltStream] = useState(false);
  const [networkRecoveryNote, setNetworkRecoveryNote] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'playing' | 'paused' | 'stopped' | 'reconnecting' | 'autoplay_blocked' | 'fallback_youtube' | 'error' | 'external'
  >('connecting');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [faultLayer, setFaultLayer] = useState<FaultLayer>('');
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [zoomMode, setZoomMode] = useState<'contain' | 'cover' | 'zoom'>('contain');
  const [aspectRatio, setAspectRatio] = useState<'auto' | '16:9' | '4:3' | '21:9' | '9:16'>('auto');
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [subtitlesOn, setSubtitlesOn] = useState<boolean>(false);

  // Real HLS quality, Data-Saver, audio language & subtitle tracks
  const [localDataSaver, setLocalDataSaver] = useState<boolean>(lowDataMode);
  const [qualities, setQualities] = useState<ParsedQualityOption[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<number>(-1);
  const [activeLevelIdx, setActiveLevelIdx] = useState<number>(-1);
  const [audioTracks, setAudioTracks] = useState<TrackChoice[]>([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<number>(-1);
  const [subtitleTracks, setSubtitleTracks] = useState<TrackChoice[]>([]);
  const [selectedSubtitleTrack, setSelectedSubtitleTrack] = useState<number>(-1);

  // Popover panels (only one open at a time)
  const [openMenu, setOpenMenu] = useState<'none' | 'quality' | 'audio' | 'subtitles' | 'info'>('none');
  const [bufferSeconds, setBufferSeconds] = useState<number>(0);
  const [startupTimeMs, setStartupTimeMs] = useState<number | null>(null);
  const [interruptionCount, setInterruptionCount] = useState<number>(0);
  const [viewMode, setViewMode] = useState<'normal' | 'theatre'>('normal');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [isLandscapeMobile, setIsLandscapeMobile] = useState<boolean>(false);
  const [hudToast, setHudToast] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const idleTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const isAnyFullscreen = isFullscreen || isPseudoFullscreen;

  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState<CommentItem | null>(null);
  const [loadingComments, setLoadingComments] = useState(false);

  const showHud = (text: string) => {
    setHudToast(text);
    if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHudToast(null), 1200);
  };

  const revealControlsTemporarily = () => {
    setControlsVisible(true);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (isAnyFullscreen && isPlaying && openMenu === 'none') {
      idleTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  };

  const effectiveStreamUrl =
    useAltStream && media?.alternativeStreamUrl ? media.alternativeStreamUrl : media?.streamUrl || '';
  const detectedFormat = useMemo(
    () => detectStreamFormat(effectiveStreamUrl, media?.playbackKind),
    [effectiveStreamUrl, media?.playbackKind],
  );
  const isAudioOnly = !useYoutubeFallback && detectedFormat === 'audio';
  const isYouTube = useYoutubeFallback || detectedFormat === 'youtube';
  const isDashStream = !useYoutubeFallback && detectedFormat === 'dash';
  const isExternalOnly = !useYoutubeFallback && (detectedFormat === 'external' || media?.playbackKind === 'external');
  const isVod = Boolean(media && !media.isLive);

  // Sync external lowDataMode prop changes smoothly
  useEffect(() => {
    setLocalDataSaver(lowDataMode);
    localDataSaverRef.current = lowDataMode;
  }, [lowDataMode]);

  // Apply Data-Saver level capping LIVE on active Hls instance — NEVER restarts playback!
  useEffect(() => {
    localDataSaverRef.current = localDataSaver;
    const hls = hlsRef.current;
    if (!hls || !hls.levels || hls.levels.length === 0) return;
    if (localDataSaver) {
      const cap = pickDataSaverCapLevel(hls.levels);
      hls.autoLevelCapping = cap;
      if (selectedQuality === -1 || (hls.levels[selectedQuality]?.height || 0) > 480) {
        hls.currentLevel = -1; // keep ABR within cap
      }
    } else {
      hls.autoLevelCapping = -1;
    }
  }, [localDataSaver, selectedQuality]);

  // Dynamic <link rel="preconnect"> to speed up DNS/TLS handshake for selected broadcaster
  useEffect(() => {
    if (!effectiveStreamUrl || isYouTube || isExternalOnly) return;
    const origin = extractOriginSafe(effectiveStreamUrl);
    if (!origin) return;
    const id = 'oj-dynamic-preconnect';
    let link = document.getElementById(id) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = id;
      link.rel = 'preconnect';
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    }
    if (link.href !== origin && link.href !== `${origin}/`) {
      link.href = origin;
    }
  }, [effectiveStreamUrl, isYouTube, isExternalOnly]);

  // Track native fullscreen changes (standard + Safari webkit prefix) & release orientation lock safely on exit
  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const fs = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(fs);
      if (fs) {
        setIsPseudoFullscreen(false);
      } else {
        setControlsVisible(true);
        try {
          (screen.orientation as { unlock?: () => void } | undefined)?.unlock?.();
        } catch {
          // ignore unsupported orientation unlock
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Auto-hide controls in Full-Screen mode during active playback; always restore on pause/menu/exit
  useEffect(() => {
    if (!isAnyFullscreen || !isPlaying || openMenu !== 'none') {
      setControlsVisible(true);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      return;
    }
    if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 3000);
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [isAnyFullscreen, isPlaying, openMenu]);

  // Clean up HUD / idle timers on unmount
  useEffect(() => {
    return () => {
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    };
  }, []);

  // Mobile landscape orientation detection — automatically expands into Theatre view on rotate
  useEffect(() => {
    const updateOrientation = () => {
      const mql = window.matchMedia?.('(orientation: landscape)');
      const isLand = Boolean(mql ? mql.matches : window.innerWidth > window.innerHeight);
      const compactHeight = window.innerHeight <= 560;
      setIsLandscapeMobile(isLand && compactHeight);
      if (isLand && compactHeight && expanded && !isAudioOnly && !isExternalOnly) {
        setViewMode('theatre');
      }
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, [expanded, isAudioOnly, isExternalOnly]);

  // Reset fullscreen/pseudo-fullscreen safely when player is minimized or closed
  useEffect(() => {
    if (!expanded) {
      setIsPseudoFullscreen(false);
      setControlsVisible(true);
    }
  }, [expanded]);

  // Reset per-channel fallback & telemetry counters when switching media item
  useEffect(() => {
    setUseYoutubeFallback(false);
    setUseAltStream(false);
    setPlaybackRate(1);
    setSubtitlesOn(Boolean(media?.subtitlesUrl));
    setElapsedSec(0);
    setFaultLayer('');
    setOpenMenu('none');
    setStartupTimeMs(null);
    setInterruptionCount(0);
    setBufferSeconds(0);
    setActiveLevelIdx(-1);
    setAudioTracks([]);
    setSelectedAudioTrack(-1);
    setSubtitleTracks([]);
    setSelectedSubtitleTrack(-1);
    startupTimeRef.current = null;
    interruptionCountRef.current = 0;
    hasPlayedOnceRef.current = false;
    autoRecoveryCountRef.current = 0;
    reportedKeyRef.current = '';
    hasAppliedResumeRef.current = false;
    lastReportedSecRef.current = -1;
    setReconnectCount(0);
  }, [media?.id, media?.subtitlesUrl]);

  const emitProgress = (el: HTMLMediaElement | null, force = false) => {
    const active = latestMediaRef.current;
    if (!active || !el || !isResumableMedia(active)) return;
    const pos = Math.floor(Number.isFinite(el.currentTime) ? el.currentTime : 0);
    const dur = Math.floor(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0);
    if (pos < MIN_RESUME_SECONDS) return;
    if (dur > 0 && computeProgressPercent(pos, dur) >= COMPLETED_PERCENT_THRESHOLD) {
      lastReportedSecRef.current = pos;
      latestCompleteCbRef.current?.(active);
      return;
    }
    if (!force && lastReportedSecRef.current >= 0 && Math.abs(pos - lastReportedSecRef.current) < 5) {
      return;
    }
    lastReportedSecRef.current = pos;
    latestProgressCbRef.current?.(active, pos, dur);
  };

  const applyPendingResume = (el: HTMLMediaElement) => {
    const active = latestMediaRef.current;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    setDuration(dur);
    if (
      !hasAppliedResumeRef.current &&
      active &&
      isResumableMedia(active) &&
      initialPositionSeconds >= MIN_RESUME_SECONDS &&
      (dur <= 0 || initialPositionSeconds < dur - 3)
    ) {
      hasAppliedResumeRef.current = true;
      try {
        el.currentTime = initialPositionSeconds;
        setCurrentTime(initialPositionSeconds);
        lastReportedSecRef.current = Math.floor(initialPositionSeconds);
        showHud(
          lang === 'ar'
            ? `استكمال من ${formatResumeTime(initialPositionSeconds)}`
            : `Resumed at ${formatResumeTime(initialPositionSeconds)}`,
        );
      } catch {
        // Ignore seek error on unready metadata
      }
    }
  };

  // Flush exact VOD playback position when tab hides, unloads, or switches item
  useEffect(() => {
    const flushNow = () => {
      const el = isAudioOnly ? audioRef.current : videoRef.current;
      emitProgress(el, true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('beforeunload', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      flushNow();
      window.removeEventListener('beforeunload', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [media?.id, isAudioOnly]);

  // Poll buffer health gently while playing (lightweight UI diagnostics, zero stream touch)
  useEffect(() => {
    if (!isPlaying || isYouTube || isExternalOnly) return;
    const timer = window.setInterval(() => {
      const el = isAudioOnly ? audioRef.current : videoRef.current;
      if (!el || !el.buffered || el.buffered.length === 0) return;
      const now = el.currentTime;
      for (let i = 0; i < el.buffered.length; i++) {
        if (el.buffered.start(i) <= now && el.buffered.end(i) >= now) {
          setBufferSeconds(Math.max(0, Number((el.buffered.end(i) - now).toFixed(1))));
          break;
        }
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isPlaying, isAudioOnly, isYouTube, isExternalOnly]);

  // Clear any pending debounced waiting/recovery timers on unmount
  const clearWaitingTimer = () => {
    if (waitingTimerRef.current !== null) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
  };

  const clearRecoveryTimer = () => {
    if (recoveryTimerRef.current !== null) {
      window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }
  };

  const markPlayingStarted = () => {
    clearWaitingTimer();
    setIsPlaying(true);
    setIsLoading(false);
    setConnectionStatus('playing');
    if (!hasPlayedOnceRef.current) {
      hasPlayedOnceRef.current = true;
      const ms = connectStartedRef.current ? Date.now() - connectStartedRef.current : 0;
      if (ms > 0) {
        startupTimeRef.current = ms;
        setStartupTimeMs(ms);
      }
      reportPlaybackSample(true, '', '', ms > 0 ? ms : null);
    }
  };

  // Debounce waiting indicator so brief buffer dips do NOT flash "Updating/Waiting"
  const handleMediaWaiting = () => {
    if (!hasPlayedOnceRef.current) {
      setIsLoading(true);
      return;
    }
    clearWaitingTimer();
    waitingTimerRef.current = window.setTimeout(() => {
      const el = isAudioOnly ? audioRef.current : videoRef.current;
      if (el && !el.paused && el.readyState < 3) {
        interruptionCountRef.current += 1;
        setInterruptionCount(interruptionCountRef.current);
        setIsLoading(true);
      }
    }, 1200);
  };

  // Report real browser playback sample to central Connection Manager
  const reportPlaybackSample = (
    ok: boolean,
    layer: FaultLayer,
    message = '',
    measuredStartupMs: number | null = null,
  ) => {
    if (!media) return;
    const key = `${media.id}:${reconnectCount}:${useAltStream ? 'alt' : 'pri'}:${ok ? 'ok' : 'err'}`;
    if (reportedKeyRef.current === key) return;
    reportedKeyRef.current = key;
    const ms = connectStartedRef.current ? Date.now() - connectStartedRef.current : 0;
    fetch('/api/universe/report-playback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemId: media.id.startsWith('uni-') ? media.id : '',
        providerName: media.providerName,
        ok,
        responseTimeMs: Math.min(Math.max(ms, 0), 30000),
        startupTimeMs: measuredStartupMs ?? startupTimeRef.current ?? undefined,
        interruptionCount: interruptionCountRef.current,
        faultLayer: layer,
        errorMessage: message.slice(0, 160),
      }),
    }).catch(() => {});
  };

  // Weak-network resilience: auto-reconnect when network drops and returns online
  useEffect(() => {
    if (!media) return;
    const onOffline = () => {
      setNetworkRecoveryNote(
        lang === 'ar'
          ? 'انقطع الاتصال بالشبكة — سيتم إعادة توصيل البث فور عودة الإنترنت.'
          : 'Network offline — playback will auto-reconnect when internet returns.',
      );
    };
    const onOnline = () => {
      setNetworkRecoveryNote(t(lang, 'weakNetworkReconnecting'));
      if (hlsRef.current) {
        try {
          hlsRef.current.startLoad();
        } catch {
          setReconnectCount((c) => c + 1);
        }
      } else {
        setReconnectCount((c) => c + 1);
      }
      window.setTimeout(() => setNetworkRecoveryNote(null), 4000);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [media?.id, lang]);

  // Load media comments asynchronously ONLY when expanded (never delays playback startup!)
  useEffect(() => {
    if (!media || !expanded) return;
    let active = true;
    setReplyingTo(null);
    setLoadingComments(true);
    apiRequest<{ comments: CommentItem[] }>(`/api/social/comments?mediaId=${encodeURIComponent(media.id)}`)
      .then((data) => {
        if (active) setComments(data.comments);
      })
      .catch(() => {
        if (active) setComments([]);
      })
      .finally(() => {
        if (active) setLoadingComments(false);
      });
    return () => {
      active = false;
    };
  }, [media?.id, expanded]);

  // MAIN STREAMING ENGINE EFFECT
  // CRITICAL FIX: `expanded` and `lowDataMode` are intentionally EXCLUDED so minimizing/expanding
  // or toggling Data-Saver Mode NEVER destroys or restarts the live stream!
  useEffect(() => {
    clearWaitingTimer();
    clearRecoveryTimer();
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setErrorMsg(null);
    setQualities([]);
    setSelectedQuality(-1);
    setActiveLevelIdx(-1);
    setAudioTracks([]);
    setSelectedAudioTrack(-1);
    setSubtitleTracks([]);
    setSelectedSubtitleTrack(-1);
    setCurrentTime(0);
    setDuration(0);
    autoRecoveryCountRef.current = 0;

    if (!media) return;

    if (useYoutubeFallback && media.youtubeId) {
      setIsLoading(false);
      setIsPlaying(true);
      setConnectionStatus('fallback_youtube');
      return;
    }

    if (detectedFormat === 'youtube') {
      setIsLoading(false);
      setIsPlaying(true);
      setConnectionStatus('playing');
      return;
    }

    if (detectedFormat === 'external' || media.playbackKind === 'external') {
      setIsLoading(false);
      setIsPlaying(false);
      setConnectionStatus('external');
      return;
    }

    if (detectedFormat === 'dash') {
      setIsLoading(false);
      setIsPlaying(false);
      setFaultLayer('browser_embed_restriction');
      setConnectionStatus('external');
      setErrorMsg(
        lang === 'ar'
          ? 'هذا البث يستخدم صيغة DASH (MPD) المحمية أو الخارجية. افتح الموقع الرسمي للمزود للمشاهدة.'
          : 'This broadcast uses MPEG-DASH (.mpd). Open the official broadcaster player for authorized playback.',
      );
      return;
    }

    if (!effectiveStreamUrl) {
      if (media.youtubeId) {
        setUseYoutubeFallback(true);
        return;
      }
      setIsLoading(false);
      setIsPlaying(false);
      setConnectionStatus('external');
      setErrorMsg(t(lang, 'playerExternalNote'));
      return;
    }

    let cancelled = false;
    const CONNECT_TIMEOUT_MS = 12000;
    connectStartedRef.current = Date.now();
    hasPlayedOnceRef.current = false;
    setElapsedSec(0);
    setFaultLayer('');
    setIsLoading(true);
    setConnectionStatus(reconnectCount > 0 ? 'reconnecting' : 'connecting');

    const tickTimer = window.setInterval(() => {
      if (cancelled) return;
      setElapsedSec(Math.min(12, Math.floor((Date.now() - connectStartedRef.current) / 1000)));
    }, 500);

    const triggerStreamFailure = (
      reasonEn: string,
      reasonAr: string,
      detectedLayer: FaultLayer = 'external_broadcaster',
    ) => {
      if (cancelled) return;
      window.clearInterval(tickTimer);
      clearWaitingTimer();
      clearRecoveryTimer();
      const effectiveLayer: FaultLayer = !navigator.onLine ? 'internet_connectivity' : detectedLayer;
      reportPlaybackSample(false, effectiveLayer, reasonEn);
      if (!useAltStream && media.alternativeStreamUrl) {
        setUseAltStream(true);
        return;
      }
      if (media.youtubeId) {
        setIsLoading(false);
        setUseYoutubeFallback(true);
        setConnectionStatus('fallback_youtube');
        return;
      }
      setIsLoading(false);
      setIsPlaying(false);
      setFaultLayer(effectiveLayer);
      setConnectionStatus('error');
      setErrorMsg(lang === 'ar' ? reasonAr : reasonEn);
    };

    const watchdogTimer = window.setTimeout(() => {
      if (cancelled) return;
      const el = detectedFormat === 'audio' ? audioRef.current : videoRef.current;
      if (el && el.readyState >= 2) return;
      triggerStreamFailure(
        'Broadcaster did not respond within 12s. Try Reconnect, Alternative Stream, or Official Broadcaster.',
        'لم يستجب المصدر خلال 12 ثانية. جرب إعادة الاتصال أو البث البديل أو الموقع الرسمي.',
        navigator.onLine ? 'external_broadcaster' : 'internet_connectivity',
      );
    }, CONNECT_TIMEOUT_MS);

    const handlePlayAttemptError = (err: unknown) => {
      if (cancelled) return;
      window.clearTimeout(watchdogTimer);
      window.clearInterval(tickTimer);
      setIsLoading(false);
      setIsPlaying(false);
      const errName = err && typeof err === 'object' && 'name' in err ? String((err as { name: string }).name) : '';
      if (errName === 'NotAllowedError') {
        setConnectionStatus('autoplay_blocked');
        return;
      }
      triggerStreamFailure(
        'Stream blocked from direct browser playback (CORS or format restriction). Open the Official Broadcaster portal.',
        'تم منع تشغيل البث مباشرة داخل المتصفح (قيود CORS أو التضمين). افتح المصدر الرسمي.',
        'browser_embed_restriction',
      );
    };

    if (detectedFormat === 'audio') {
      const audioEl = audioRef.current;
      if (!audioEl) {
        window.clearTimeout(watchdogTimer);
        window.clearInterval(tickTimer);
        return;
      }
      if (audioEl.src !== effectiveStreamUrl) {
        audioEl.src = effectiveStreamUrl;
      }
      audioEl.volume = muted ? 0 : volume;
      audioEl.playbackRate = media.isLive ? 1 : playbackRate;
      audioEl
        .play()
        .then(() => {
          if (cancelled) return;
          window.clearTimeout(watchdogTimer);
          window.clearInterval(tickTimer);
          markPlayingStarted();
        })
        .catch(handlePlayAttemptError);

      return () => {
        cancelled = true;
        window.clearTimeout(watchdogTimer);
        window.clearInterval(tickTimer);
      };
    }

    const videoEl = videoRef.current;
    if (!videoEl) {
      window.clearTimeout(watchdogTimer);
      window.clearInterval(tickTimer);
      return;
    }
    videoEl.volume = muted ? 0 : volume;
    videoEl.playbackRate = media.isLive ? 1 : playbackRate;

    if (detectedFormat === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls(createOptimalHlsConfig(localDataSaverRef.current));
        hlsRef.current = hls;
        hls.loadSource(effectiveStreamUrl);
        hls.attachMedia(videoEl);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          if (cancelled) return;
          window.clearTimeout(watchdogTimer);
          window.clearInterval(tickTimer);
          const parsedQualities = buildQualityOptions(
            data.levels,
            lang === 'ar' ? 'جودة تلقائية' : 'Auto Quality',
          );
          setQualities(parsedQualities);
          if (localDataSaverRef.current && data.levels.length > 0) {
            hls.autoLevelCapping = pickDataSaverCapLevel(data.levels);
          }

          // Real audio language tracks (only when broadcaster provides them)
          if (Array.isArray(hls.audioTracks) && hls.audioTracks.length > 0) {
            setAudioTracks(
              hls.audioTracks.map((tr, i) => ({
                id: i,
                label: tr.name || tr.lang || `Audio ${i + 1}`,
                lang: tr.lang || '',
              })),
            );
            setSelectedAudioTrack(hls.audioTrack);
          }

          // Real subtitle tracks (only when broadcaster provides them)
          if (Array.isArray(hls.subtitleTracks) && hls.subtitleTracks.length > 0) {
            setSubtitleTracks(
              hls.subtitleTracks.map((tr, i) => ({
                id: i,
                label: tr.name || tr.lang || `Subtitles ${i + 1}`,
                lang: tr.lang || '',
              })),
            );
            setSelectedSubtitleTrack(hls.subtitleTrack);
          }

          videoEl
            .play()
            .then(() => {
              if (!cancelled) markPlayingStarted();
            })
            .catch(handlePlayAttemptError);
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
          if (!cancelled) setActiveLevelIdx(data.level);
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_evt, data) => {
          if (cancelled) return;
          setAudioTracks(
            (data.audioTracks || []).map((tr, i) => ({
              id: i,
              label: tr.name || tr.lang || `Audio ${i + 1}`,
              lang: tr.lang || '',
            })),
          );
          setSelectedAudioTrack(hls.audioTrack);
        });

        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_evt, data) => {
          if (cancelled) return;
          setSubtitleTracks(
            (data.subtitleTracks || []).map((tr, i) => ({
              id: i,
              label: tr.name || tr.lang || `Subtitles ${i + 1}`,
              lang: tr.lang || '',
            })),
          );
          setSelectedSubtitleTrack(hls.subtitleTrack);
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (cancelled) return;
          if (!data.fatal) return;

          const status = (data.response as { code?: number } | undefined)?.code;
          const isAuthBlocked = status === 403 || status === 401;

          // Seamless automatic recovery for transient network / decoder errors (never tears down player immediately!)
          if (!isAuthBlocked && autoRecoveryCountRef.current < MAX_AUTO_RECOVERIES) {
            const attempt = autoRecoveryCountRef.current;
            autoRecoveryCountRef.current += 1;
            const delay = getReconnectBackoffMs(attempt);
            if (hasPlayedOnceRef.current) {
              interruptionCountRef.current += 1;
              setInterruptionCount(interruptionCountRef.current);
            }
            setConnectionStatus('reconnecting');
            clearRecoveryTimer();
            recoveryTimerRef.current = window.setTimeout(() => {
              if (cancelled || !hlsRef.current) return;
              if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                hlsRef.current.recoverMediaError();
              } else {
                hlsRef.current.startLoad();
              }
            }, delay);
            return;
          }

          window.clearTimeout(watchdogTimer);
          const layer: FaultLayer =
            isAuthBlocked || status === 0
              ? 'browser_embed_restriction'
              : data.type === Hls.ErrorTypes.MEDIA_ERROR
                ? 'one_junubi_app'
                : 'external_broadcaster';
          triggerStreamFailure(
            isAuthBlocked
              ? 'Broadcaster rejected embedded playback (HTTP 403/401). Open the official site to watch.'
              : 'Live stream unavailable from broadcaster right now. Try Alternative Stream or Official Source.',
            isAuthBlocked
              ? 'رفض المصدر البث المضمّن (HTTP 403/401). افتح الموقع الرسمي للمشاهدة.'
              : 'البث المباشر غير متاح حالياً من المصدر. جرب البث البديل أو الموقع الرسمي.',
            layer,
          );
        });
      } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        videoEl.src = effectiveStreamUrl;
        videoEl
          .play()
          .then(() => {
            if (cancelled) return;
            window.clearTimeout(watchdogTimer);
            window.clearInterval(tickTimer);
            markPlayingStarted();
          })
          .catch(handlePlayAttemptError);
      } else {
        window.clearTimeout(watchdogTimer);
        window.clearInterval(tickTimer);
        if (media.youtubeId) {
          setUseYoutubeFallback(true);
        } else {
          setIsLoading(false);
          setFaultLayer('browser_embed_restriction');
          setConnectionStatus('error');
          setErrorMsg('HLS playback is not supported in this browser.');
        }
      }
    } else if (detectedFormat === 'mp4') {
      videoEl.src = effectiveStreamUrl;
      videoEl
        .play()
        .then(() => {
          if (cancelled) return;
          window.clearTimeout(watchdogTimer);
          window.clearInterval(tickTimer);
          markPlayingStarted();
        })
        .catch(handlePlayAttemptError);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(watchdogTimer);
      window.clearInterval(tickTimer);
      clearWaitingTimer();
      clearRecoveryTimer();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [media?.id, effectiveStreamUrl, reconnectCount, useYoutubeFallback, detectedFormat]);

  // Keep volume & VOD speed synced
  useEffect(() => {
    const activeVol = muted ? 0 : volume;
    const rate = media?.isLive ? 1 : playbackRate;
    if (videoRef.current) {
      videoRef.current.volume = activeVol;
      videoRef.current.muted = muted;
      videoRef.current.playbackRate = rate;
    }
    if (audioRef.current) {
      audioRef.current.volume = activeVol;
      audioRef.current.muted = muted;
      audioRef.current.playbackRate = rate;
    }
  }, [volume, muted, playbackRate, media?.isLive]);

  // Keep HTML5 <track> subtitle mode synced
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks || v.textTracks.length === 0) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = subtitlesOn ? 'showing' : 'hidden';
    }
  }, [subtitlesOn, media?.id]);

  // Remote-friendly keyboard shortcuts while expanded player is active
  // (declared above early return to satisfy React Rules of Hooks)
  const shortcutsRef = useRef<{
    togglePlay: () => void;
    handleFullscreen: () => void;
    toggleTheatre: () => void;
    toggleMute: () => void;
    toggleSubtitles: () => void;
    skipSeconds: (delta: number) => void;
    adjustVolume: (delta: number) => void;
    handleEscape: () => void;
    revealControls: () => void;
    canPlayPause: boolean;
    canSeek: boolean;
    hasAnySubtitles: boolean;
  }>({
    togglePlay: () => {},
    handleFullscreen: () => {},
    toggleTheatre: () => {},
    toggleMute: () => {},
    toggleSubtitles: () => {},
    skipSeconds: () => {},
    adjustVolume: () => {},
    handleEscape: () => {},
    revealControls: () => {},
    canPlayPause: false,
    canSeek: false,
    hasAnySubtitles: false,
  });

  useEffect(() => {
    if (!expanded || !media) return;
    const onRemoteKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      const s = shortcutsRef.current;
      s.revealControls();
      if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        if (!s.canPlayPause) return;
        e.preventDefault();
        s.togglePlay();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        s.toggleMute();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        s.handleFullscreen();
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        s.toggleTheatre();
      } else if (e.key === 'c' || e.key === 'C') {
        if (!s.hasAnySubtitles) return;
        e.preventDefault();
        s.toggleSubtitles();
      } else if (e.key === 'ArrowLeft') {
        if (!s.canSeek) return;
        e.preventDefault();
        s.skipSeconds(-10);
      } else if (e.key === 'ArrowRight') {
        if (!s.canSeek) return;
        e.preventDefault();
        s.skipSeconds(10);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        s.adjustVolume(0.1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        s.adjustVolume(-0.1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        s.handleEscape();
      }
    };
    window.addEventListener('keydown', onRemoteKey);
    return () => window.removeEventListener('keydown', onRemoteKey);
  }, [expanded, media]);

  if (!media) return null;

  const title = lang === 'ar' ? media.titleAr || media.title : media.title;
  const country = lang === 'ar' ? media.countryAr || media.country : media.country;

  const activeLevelObj =
    hlsRef.current && activeLevelIdx >= 0
      ? (hlsRef.current.levels?.[activeLevelIdx] as
          | { height?: number; bitrate?: number; frameRate?: number; videoRange?: string }
          | undefined)
      : undefined;
  const activeResLabel = getResolutionTierLabel(activeLevelObj?.height);
  const activeBitrateLabel = formatBitrateLabel(activeLevelObj?.bitrate);
  const activeFrameRateLabel = formatFrameRateLabel(activeLevelObj?.frameRate);
  const activeVideoRangeLabel = formatVideoRangeLabel(activeLevelObj?.videoRange);

  const selectedQualityObj = qualities.find((q) => q.index === selectedQuality);
  const qualityBadgeText =
    selectedQuality === -1
      ? activeResLabel
        ? `Auto · ${activeResLabel.split(' ')[0]}`
        : localDataSaver
          ? lang === 'ar'
            ? 'توفير البيانات'
            : 'Data Saver'
          : 'Auto'
      : selectedQualityObj?.resolutionLabel?.split(' ')[0] || selectedQualityObj?.label || 'Auto';

  const togglePlay = async () => {
    const el = isAudioOnly ? audioRef.current : videoRef.current;
    if (!el) return;
    if (el.paused) {
      try {
        await el.play();
        markPlayingStarted();
        setErrorMsg(null);
      } catch {
        setConnectionStatus('error');
        setErrorMsg(lang === 'ar' ? 'تعذر بدء التشغيل.' : 'Playback could not start.');
      }
    } else {
      el.pause();
      setIsPlaying(false);
      setConnectionStatus('paused');
    }
  };

  const handleStop = () => {
    const el = isAudioOnly ? audioRef.current : videoRef.current;
    if (el) {
      emitProgress(el, true);
      el.pause();
      if (isVod) {
        try {
          el.currentTime = 0;
          setCurrentTime(0);
        } catch {
          // ignore unseekable
        }
      }
    }
    setIsPlaying(false);
    setConnectionStatus('stopped');
  };

  const handleSeek = (val: number) => {
    if (!isVod) return;
    const el = isAudioOnly ? audioRef.current : videoRef.current;
    if (!el || !Number.isFinite(val)) return;
    const maxVal = duration > 0 ? duration : el.duration || 0;
    const clamped = Math.max(0, maxVal > 0 ? Math.min(maxVal, val) : val);
    el.currentTime = clamped;
    setCurrentTime(clamped);
    emitProgress(el, true);
  };

  const handleSkipSeconds = (delta: number) => {
    if (!isVod) return;
    const el = isAudioOnly ? audioRef.current : videoRef.current;
    if (!el) return;
    handleSeek((el.currentTime || 0) + delta);
  };

  const handleQualityChange = (idx: number) => {
    setSelectedQuality(idx);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = idx;
      if (idx !== -1 && localDataSaver) {
        setLocalDataSaver(false);
      }
    }
    setOpenMenu('none');
  };

  const handleAudioTrackChange = (idx: number) => {
    setSelectedAudioTrack(idx);
    if (hlsRef.current) {
      hlsRef.current.audioTrack = idx;
    }
    setOpenMenu('none');
  };

  const handleSubtitleTrackChange = (idx: number) => {
    setSelectedSubtitleTrack(idx);
    if (hlsRef.current) {
      hlsRef.current.subtitleTrack = idx;
      hlsRef.current.subtitleDisplay = idx >= 0;
    }
    setSubtitlesOn(idx >= 0);
    setOpenMenu('none');
  };

  const exitAllFullscreen = async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
      await Promise.resolve(doc.webkitExitFullscreen()).catch(() => {});
    }
    setIsPseudoFullscreen(false);
    setControlsVisible(true);
    try {
      (screen.orientation as { unlock?: () => void } | undefined)?.unlock?.();
    } catch {
      // ignore unsupported orientation unlock
    }
  };

  const handleSetNormalMode = async () => {
    if (isAnyFullscreen) await exitAllFullscreen();
    setViewMode('normal');
    showHud(lang === 'ar' ? 'الوضع العادي' : 'Normal Mode');
  };

  const handleToggleTheatre = async () => {
    if (isAnyFullscreen) {
      await exitAllFullscreen();
      setViewMode('theatre');
      showHud(lang === 'ar' ? 'وضع المسرح' : 'Theatre Mode');
      return;
    }
    setViewMode((prev) => {
      const next = prev === 'theatre' ? 'normal' : 'theatre';
      showHud(
        next === 'theatre'
          ? lang === 'ar'
            ? 'وضع المسرح'
            : 'Theatre Mode'
          : lang === 'ar'
            ? 'الوضع العادي'
            : 'Normal Mode',
      );
      return next;
    });
  };

  const handleFullscreen = async () => {
    const el = containerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    const vid = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    if (!el) return;
    if (isAnyFullscreen) {
      await exitAllFullscreen();
      showHud(lang === 'ar' ? 'تم الخروج من ملء الشاشة' : 'Exited Full-Screen');
      return;
    }
    try {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await Promise.resolve(el.webkitRequestFullscreen());
      } else if (vid && typeof vid.webkitEnterFullscreen === 'function' && !isAudioOnly && !isYouTube && !isExternalOnly) {
        // iPhone / iOS Safari native video fullscreen fallback
        vid.webkitEnterFullscreen();
        return;
      } else {
        // Seamless full-viewport fallback when browser/iframe blocks native Fullscreen API
        setIsPseudoFullscreen(true);
      }
      showHud(lang === 'ar' ? 'وضع ملء الشاشة' : 'Full-Screen Mode');
      revealControlsTemporarily();
      try {
        const orient = screen.orientation as { lock?: (mode: string) => Promise<void> } | undefined;
        await orient?.lock?.('landscape');
      } catch {
        // Desktop / unsupported browser ignores orientation lock
      }
    } catch {
      // Fall back cleanly to full-viewport CSS fullscreen mode so button always works
      setIsPseudoFullscreen(true);
      showHud(lang === 'ar' ? 'وضع ملء الشاشة' : 'Full-Screen Mode');
      revealControlsTemporarily();
    }
  };

  const handlePiP = async () => {
    if (videoRef.current && document.pictureInPictureEnabled) {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await videoRef.current.requestPictureInPicture();
        }
      } catch {
        // ignore unsupported PiP
      }
    }
  };

  const handleCastRemote = async () => {
    const el = (isAudioOnly ? audioRef.current : videoRef.current) as
      | (HTMLMediaElement & {
          remote?: { state?: string; prompt?: () => Promise<void> };
          webkitShowPlaybackTargetPicker?: () => void;
        })
      | null;
    if (isYouTube || isExternalOnly || !el) {
      onNotify(
        lang === 'ar'
          ? 'استخدم ميزة البث المدمجة في المتصفح أو افتح المصدر الرسمي لبث هذا المحتوى على التلفاز.'
          : 'Use your browser Cast tab menu or open the official source to cast YouTube or external portals.',
      );
      return;
    }
    try {
      if (typeof el.webkitShowPlaybackTargetPicker === 'function') {
        el.webkitShowPlaybackTargetPicker();
        return;
      }
      if (el.remote && typeof el.remote.prompt === 'function') {
        await el.remote.prompt();
        return;
      }
      onNotify(
        lang === 'ar'
          ? 'متصفحك الحالي لا يدعم البث المباشر (Chromecast / AirPlay). جرّب Chrome أو Edge أو Safari على نفس شبكة التلفاز.'
          : 'Remote Playback is not available in this browser. Use Chrome/Edge (Chromecast) or Safari (AirPlay) on the same Wi-Fi network as your TV.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/cancel|abort/i.test(msg)) {
        onNotify(
          lang === 'ar'
            ? 'تعذّر العثور على جهاز بث متاح. تأكد من تشغيل Chromecast أو Smart TV على نفس الشبكة.'
            : 'No compatible Cast receiver was found on this network. Ensure your Chromecast or Smart TV is on the same Wi-Fi.',
        );
      }
    }
  };

  const handleAuthorizedDownload = async () => {
    if (!media.isDownloadable) return;
    setDownloading(true);
    try {
      let info: { allowed: boolean; downloadUrl: string; filename: string; licenseNote: string };
      try {
        info = await apiRequest(`/api/media/${encodeURIComponent(media.id)}/download`);
      } catch {
        info = await apiRequest(`/api/universe/${encodeURIComponent(media.id)}/download`);
      }
      if (info.allowed && info.downloadUrl) {
        const a = document.createElement('a');
        a.href = info.downloadUrl;
        a.download = info.filename || 'one-junubi-media.mp4';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        onNotify(info.licenseNote || (lang === 'ar' ? 'بدأ تنزيل الملف المصرح به' : 'Authorized download started'));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download is not permitted for this source.');
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = async () => {
    const url = media.fallbackUrl || media.streamUrl || window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      onNotify(lang === 'ar' ? 'تم نسخ رابط البث' : 'Broadcast link copied to clipboard');
    } catch {
      onNotify(url);
    }
  };

  const handleSwitchAlternative = () => {
    if (media.alternativeStreamUrl) {
      setUseYoutubeFallback(false);
      setUseAltStream((prev) => !prev);
      setReconnectCount((c) => c + 1);
    } else if (media.youtubeId) {
      setUseYoutubeFallback((prev) => !prev);
    }
  };

  const officialHref =
    media.fallbackUrl || (media.youtubeId ? `https://www.youtube.com/watch?v=${media.youtubeId}` : media.streamUrl);

  const zoomClass =
    zoomMode === 'cover' ? 'object-cover' : zoomMode === 'zoom' ? 'object-cover scale-125' : 'object-contain';

  const aspectFrameClass =
    aspectRatio === '4:3'
      ? 'aspect-[4/3] max-h-[76vh] mx-auto'
      : aspectRatio === '21:9'
        ? 'aspect-[21/9] max-h-[76vh] mx-auto'
        : aspectRatio === '9:16'
          ? 'aspect-[9/16] max-h-[76vh] w-auto mx-auto'
          : aspectRatio === '16:9'
            ? 'aspect-video max-h-[76vh] mx-auto'
            : '';

  const aspectVideoClass =
    aspectRatio === '4:3'
      ? 'aspect-[4/3] max-w-full max-h-full w-auto h-auto object-contain'
      : aspectRatio === '21:9'
        ? 'aspect-[21/9] max-w-full max-h-full w-full h-auto object-contain'
        : aspectRatio === '9:16'
          ? 'aspect-[9/16] max-w-full max-h-full h-full w-auto object-contain'
          : aspectRatio === '16:9'
            ? 'aspect-video max-w-full max-h-full w-auto h-auto object-contain'
            : '';

  const canSwitchAlternative = Boolean(media.alternativeStreamUrl || (media.youtubeId && media.streamUrl));
  const hasAnySubtitles = subtitleTracks.length > 0 || Boolean(media.subtitlesUrl);
  const subscriptionRequired =
    /subscription required|تتطلب اشتراك/i.test(`${media.description || ''} ${media.descriptionAr || ''}`);

  shortcutsRef.current = {
    togglePlay: () => {
      void togglePlay();
    },
    handleFullscreen: () => {
      void handleFullscreen();
    },
    toggleTheatre: () => {
      void handleToggleTheatre();
    },
    toggleMute: () => {
      setMuted((m) => {
        showHud(!m ? (lang === 'ar' ? 'كتم الصوت' : 'Muted') : lang === 'ar' ? 'تشغيل الصوت' : 'Unmuted');
        return !m;
      });
    },
    toggleSubtitles: () => {
      if (subtitleTracks.length > 0) {
        setOpenMenu((m) => (m === 'subtitles' ? 'none' : 'subtitles'));
      } else {
        setSubtitlesOn((s) => !s);
      }
    },
    skipSeconds: (delta: number) => {
      handleSkipSeconds(delta);
      showHud(delta > 0 ? `+${delta}s` : `${delta}s`);
    },
    adjustVolume: (delta: number) => {
      setMuted(false);
      setVolume((v) => {
        const next = Math.max(0, Math.min(1, Number((v + delta).toFixed(2))));
        showHud(`${lang === 'ar' ? 'الصوت' : 'Volume'} ${Math.round(next * 100)}%`);
        return next;
      });
    },
    handleEscape: () => {
      if (isAnyFullscreen) {
        void exitAllFullscreen();
        return;
      }
      if (openMenu !== 'none') {
        setOpenMenu('none');
        return;
      }
      if (viewMode === 'theatre') {
        setViewMode('normal');
        showHud(lang === 'ar' ? 'الوضع العادي' : 'Normal Mode');
        return;
      }
      onSetExpanded(false);
    },
    revealControls: () => {
      revealControlsTemporarily();
    },
    canPlayPause: !isYouTube && !isExternalOnly && !isDashStream,
    canSeek: isVod && !isYouTube && !isExternalOnly && !isDashStream,
    hasAnySubtitles,
  };

  const activePlayerModeLabel = !expanded ? 'mini' : isAnyFullscreen ? 'fullscreen' : viewMode;
  const focusBtnClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-1 focus-visible:ring-offset-slate-950';

  return (
    <>
      {/* Persistent audio element for radio/music/podcast */}
      <audio
        ref={audioRef}
        onPlaying={markPlayingStarted}
        onPause={(e) => {
          setIsPlaying(false);
          if (connectionStatus === 'playing') setConnectionStatus('paused');
          emitProgress(e.currentTarget, true);
        }}
        onEnded={() => {
          setIsPlaying(false);
          const active = latestMediaRef.current;
          if (active && isResumableMedia(active)) latestCompleteCbRef.current?.(active);
        }}
        onWaiting={handleMediaWaiting}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
          emitProgress(e.currentTarget, false);
        }}
        onLoadedMetadata={(e) => applyPendingResume(e.currentTarget)}
        onError={() => {
          setIsLoading(false);
          setIsPlaying(false);
          const layer: FaultLayer = navigator.onLine ? 'external_broadcaster' : 'internet_connectivity';
          setFaultLayer(layer);
          reportPlaybackSample(false, layer, 'Audio stream error');
          if (!useAltStream && media.alternativeStreamUrl) {
            setUseAltStream(true);
            return;
          }
          setConnectionStatus('error');
          setErrorMsg(
            lang === 'ar'
              ? 'تعذر الاتصال بالبث الصوتي. استخدم إعادة الاتصال أو المصدر الرسمي.'
              : 'Audio stream unavailable from broadcaster. Try Reconnect or Official Source.',
          );
        }}
      />

      {/* SINGLE PERSISTENT PLAYER CONTAINER: switches between Mini, Normal, Theatre, and Full-Screen via CSS (NO unmount, NO stream restart!) */}
      <div
        ref={containerRef}
        data-player-mode={activePlayerModeLabel}
        data-controls-visible={controlsVisible ? 'true' : 'false'}
        onPointerMove={() => {
          if (isAnyFullscreen) revealControlsTemporarily();
        }}
        onPointerDown={() => {
          if (isAnyFullscreen) revealControlsTemporarily();
        }}
        onTouchStart={() => {
          if (isAnyFullscreen) revealControlsTemporarily();
        }}
        className={
          expanded
            ? isAnyFullscreen
              ? `fixed inset-0 z-[80] bg-black flex flex-col overflow-hidden ${
                  !controlsVisible && isPlaying ? 'cursor-none' : ''
                }`
              : 'fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col overflow-y-auto'
            : 'fixed bottom-16 md:bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#13151C]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-2xl'
        }
      >
        <div
          className={
            expanded
              ? isAnyFullscreen
                ? 'relative w-full h-full flex flex-col justify-center'
                : viewMode === 'theatre'
                  ? 'w-full mx-auto px-0 sm:px-2 md:px-4 py-2 sm:py-3 flex flex-col gap-3'
                  : 'max-w-7xl w-full mx-auto p-3 sm:p-4 md:p-6 flex flex-col gap-4'
              : 'max-w-7xl w-full mx-auto px-3 sm:px-4 py-2 flex items-center justify-between gap-3'
          }
        >
          {/* Expanded Header (auto-hides in Full-Screen mode when idle) */}
          {expanded && (
            <div
              className={
                isAnyFullscreen
                  ? `absolute top-0 inset-x-0 z-30 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition-opacity duration-300 ${
                      controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`
                  : `flex flex-wrap items-center justify-between gap-3 ${viewMode === 'theatre' ? 'px-3 sm:px-2' : ''}`
              }
            >
              <div className="min-w-0 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    void (isAnyFullscreen ? exitAllFullscreen() : Promise.resolve()).then(() => {
                      onSetExpanded(false);
                      onBackToLibrary?.();
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800/90 text-slate-200 hover:bg-slate-700 text-xs font-medium shrink-0 ${focusBtnClass}`}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{t(lang, 'backToLibrary')}</span>
                </button>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-amber-400 truncate">
                    {categoryLabel(lang, media.category)} · {country} · {media.providerName}
                    {media.isLive ? ` · ${t(lang, 'liveNow')}` : ''}
                    {localDataSaver ? (lang === 'ar' ? ' · توفير البيانات' : ' · Data Saver') : ''}
                  </p>
                  <h2 className="text-base sm:text-xl md:text-2xl font-display font-bold text-white truncate">
                    {title}
                  </h2>
                </div>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* 3-Mode Viewing Switcher: Normal · Theatre · Full-Screen */}
                <div
                  role="group"
                  aria-label={lang === 'ar' ? 'أوضاع المشاهدة' : 'Viewing modes'}
                  className="inline-flex items-center rounded-lg bg-slate-900/90 border border-slate-700/80 p-0.5 gap-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={activePlayerModeLabel === 'normal'}
                    onClick={() => void handleSetNormalMode()}
                    title={lang === 'ar' ? 'الوضع العادي' : 'Normal Mode'}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors ${focusBtnClass} ${
                      activePlayerModeLabel === 'normal'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Tv className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">{lang === 'ar' ? 'عادي' : 'Normal'}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={activePlayerModeLabel === 'theatre'}
                    onClick={() => void handleToggleTheatre()}
                    title={lang === 'ar' ? 'وضع المسرح (T)' : 'Theatre Mode (T)'}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors ${focusBtnClass} ${
                      activePlayerModeLabel === 'theatre'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <RectangleHorizontal className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">{lang === 'ar' ? 'مسرح' : 'Theatre'}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={isAnyFullscreen}
                    onClick={() => void handleFullscreen()}
                    title={isAnyFullscreen ? (lang === 'ar' ? 'إنهاء ملء الشاشة (Esc)' : 'Exit Full-Screen (Esc)') : lang === 'ar' ? 'ملء الشاشة (F)' : 'Full-Screen (F)'}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors ${focusBtnClass} ${
                      isAnyFullscreen
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {isAnyFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    <span className="hidden md:inline">{isAnyFullscreen ? (lang === 'ar' ? 'خروج' : 'Exit Full') : lang === 'ar' ? 'ملء' : 'Full-Screen'}</span>
                  </button>
                </div>

                {!isAnyFullscreen && (
                  <button
                    type="button"
                    onClick={() => onSetExpanded(false)}
                    aria-label="Minimize player"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs font-medium ${focusBtnClass}`}
                  >
                    <Minimize2 className="w-4 h-4" />
                    <span className="hidden sm:inline">{lang === 'ar' ? 'تصغير' : 'Minimize'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const el = isAudioOnly ? audioRef.current : videoRef.current;
                    emitProgress(el, true);
                    void (isAnyFullscreen ? exitAllFullscreen() : Promise.resolve()).then(() => onClose());
                  }}
                  aria-label={t(lang, 'closePlayer')}
                  className={`inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-800/90 text-slate-200 hover:bg-red-600 ${focusBtnClass}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {expanded && !isAnyFullscreen && networkRecoveryNote && (
            <div className="rounded-lg bg-amber-500/15 border border-amber-500/40 px-3 py-2 text-xs text-amber-200 flex items-center gap-2 mx-3 sm:mx-0">
              <Wifi className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{networkRecoveryNote}</span>
            </div>
          )}

          {/* Main Grid (Normal), Full-Width Stacked (Theatre), Full-Viewport Canvas (Full-Screen), OR Flex Row (Mini) */}
          <div
            className={
              expanded
                ? isAnyFullscreen
                  ? 'w-full h-full flex flex-col justify-center items-center relative'
                  : viewMode === 'theatre'
                    ? 'flex flex-col gap-4 w-full'
                    : 'grid grid-cols-1 lg:grid-cols-3 gap-5 items-start'
                : 'flex items-center gap-3 min-w-0 flex-1'
            }
          >
            <div
              className={
                expanded
                  ? isAnyFullscreen
                    ? 'w-full h-full flex flex-col justify-center relative'
                    : viewMode === 'theatre'
                      ? 'w-full flex flex-col gap-3'
                      : 'lg:col-span-2 flex flex-col gap-3'
                  : 'flex items-center gap-3 min-w-0 flex-1'
              }
            >
              {/* Persistent Video / YouTube / External / Audio Artwork Viewport */}
              <div
                onClick={() => {
                  if (!expanded) {
                    onSetExpanded(true);
                  } else if (isAnyFullscreen) {
                    revealControlsTemporarily();
                  }
                }}
                onDoubleClick={() => {
                  if (expanded && !isYouTube && !isExternalOnly) {
                    void handleFullscreen();
                  }
                }}
                className={
                  expanded
                    ? isAnyFullscreen
                      ? 'relative w-full h-full bg-black flex items-center justify-center overflow-hidden'
                      : viewMode === 'theatre'
                        ? `relative w-full bg-black sm:rounded-xl overflow-hidden border-y sm:border border-slate-800 flex items-center justify-center ${
                            aspectRatio !== 'auto'
                              ? aspectFrameClass
                              : isLandscapeMobile
                                ? 'h-[78vh]'
                                : 'aspect-video max-h-[76vh]'
                          }`
                        : `relative w-full rounded-xl overflow-hidden bg-black border border-slate-800 flex items-center justify-center ${
                            aspectRatio !== 'auto' ? aspectFrameClass : 'aspect-video'
                          }`
                    : 'relative w-16 h-10 rounded overflow-hidden bg-black shrink-0 cursor-pointer flex items-center justify-center'
                }
              >
                {/* Transient Mode / Shortcut HUD Toast */}
                {expanded && hudToast && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-40 rounded-lg bg-black/80 border border-amber-500/50 px-3.5 py-1.5 text-xs font-mono font-semibold text-amber-300 shadow-lg"
                  >
                    {hudToast}
                  </div>
                )}
                {isYouTube && media.youtubeId ? (
                  <iframe
                    title={title}
                    src={buildYouTubeEmbedUrl(media.youtubeId, true)}
                    className="w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                ) : isExternalOnly || isDashStream || isAudioOnly ? (
                  <div className="w-full h-full relative">
                    <UniverseThumbnail
                      src={media.thumbnailUrl}
                      alt={title}
                      title={title}
                      category={media.category}
                      region={media.region}
                      providerName={media.providerName}
                      country={lang === 'ar' ? media.countryAr || media.country : media.country}
                      isLive={media.isLive}
                      priority
                      className="w-full h-full"
                    />
                    {expanded && (
                      <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center p-5 text-center gap-3.5">
                        {isAudioOnly ? (
                          <>
                            <button
                              type="button"
                              onClick={togglePlay}
                              aria-label={isPlaying ? (lang === 'ar' ? 'إيقاف مؤقت' : 'Pause') : (lang === 'ar' ? 'تشغيل' : 'Play')}
                              className="w-16 h-16 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center hover:bg-amber-400 transition-colors shadow-xl"
                            >
                              {isPlaying ? <Pause className="w-7 h-7" /> : <Play className="w-7 h-7 fill-current ms-1" />}
                            </button>
                            <p className="text-sm font-medium text-white max-w-md drop-shadow">
                              {isLoading
                                ? t(lang, 'loading')
                                : isPlaying
                                  ? media.isLive
                                    ? lang === 'ar'
                                      ? 'البث الصوتي المباشر يعمل الآن'
                                      : 'Live Audio Stream Active'
                                    : lang === 'ar'
                                      ? 'جاري تشغيل المقطع الصوتي الرسمي'
                                      : 'Official Audio Track Playing'
                                  : lang === 'ar'
                                    ? 'اضغط للتشغيل'
                                    : 'Press Play to Listen'}
                            </p>
                          </>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-mono font-semibold uppercase tracking-wider">
                              {subscriptionRequired
                                ? lang === 'ar'
                                  ? 'يتطلب اشتراكاً رسمياً'
                                  : 'Official Subscription Required'
                                : isDashStream
                                  ? 'MPEG-DASH External Player'
                                  : lang === 'ar'
                                    ? 'يتطلب المشغل الرسمي'
                                    : 'External Official Player Required'}
                            </span>
                            <p className="text-sm text-slate-200 max-w-md">
                              {errorMsg || t(lang, 'playerExternalNote')}
                            </p>
                            {(lang === 'ar' ? media.descriptionAr || media.description : media.description) && (
                              <p className="text-xs text-slate-300/90 max-w-lg line-clamp-3">
                                {lang === 'ar' ? media.descriptionAr || media.description : media.description}
                              </p>
                            )}
                            {officialHref && (
                              <a
                                href={officialHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400"
                              >
                                <ExternalLink className="w-4 h-4" />
                                {t(lang, 'openOfficial')}
                              </a>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <video
                    ref={videoRef}
                    playsInline
                    poster={media.thumbnailUrl || undefined}
                    crossOrigin={media.subtitlesUrl ? 'anonymous' : undefined}
                    onPlaying={markPlayingStarted}
                    onPause={(e) => {
                      setIsPlaying(false);
                      if (connectionStatus === 'playing') setConnectionStatus('paused');
                      emitProgress(e.currentTarget, true);
                    }}
                    onEnded={() => {
                      setIsPlaying(false);
                      const active = latestMediaRef.current;
                      if (active && isResumableMedia(active)) latestCompleteCbRef.current?.(active);
                    }}
                    onWaiting={handleMediaWaiting}
                    onCanPlay={() => clearWaitingTimer()}
                    onTimeUpdate={(e) => {
                      setCurrentTime(e.currentTarget.currentTime);
                      emitProgress(e.currentTarget, false);
                    }}
                    onLoadedMetadata={(e) => applyPendingResume(e.currentTarget)}
                    onError={() => {
                      clearWaitingTimer();
                      setIsLoading(false);
                      setIsPlaying(false);
                      if (!useAltStream && media.alternativeStreamUrl) {
                        setUseAltStream(true);
                        return;
                      }
                      if (media.youtubeId && !useYoutubeFallback) {
                        setUseYoutubeFallback(true);
                        setConnectionStatus('fallback_youtube');
                        return;
                      }
                      setConnectionStatus('error');
                      setErrorMsg(
                        lang === 'ar'
                          ? 'تعذر تشغيل الفيديو داخل المتصفح. جرب إعادة الاتصال أو البث البديل أو المصدر الرسمي.'
                          : 'Video failed to play directly. Try Reconnect, Alternative Stream, or Official Broadcaster.',
                      );
                    }}
                    className={`transition-transform ${
                      expanded
                        ? aspectRatio !== 'auto'
                          ? isAnyFullscreen
                            ? aspectVideoClass
                            : `w-full h-full ${zoomMode === 'zoom' ? 'object-contain scale-125' : 'object-contain'}`
                          : `w-full h-full ${zoomClass}`
                        : 'w-full h-full object-cover'
                    }`}
                  >
                    {media.subtitlesUrl && (
                      <track
                        kind="subtitles"
                        src={media.subtitlesUrl}
                        srcLang={lang}
                        label={lang === 'ar' ? 'الترجمة' : 'Subtitles'}
                        default={subtitlesOn}
                      />
                    )}
                  </video>
                )}

                {expanded && isLoading && !isYouTube && !isExternalOnly && !isDashStream && (
                  <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2 pointer-events-none overflow-hidden">
                    {!hasPlayedOnceRef.current && media.thumbnailUrl && (
                      <div className="absolute inset-0 opacity-45">
                        <UniverseThumbnail
                          src={media.thumbnailUrl}
                          alt={title}
                          title={title}
                          category={media.category}
                          region={media.region}
                          providerName={media.providerName}
                          country={lang === 'ar' ? media.countryAr || media.country : media.country}
                          isLive={media.isLive}
                          priority
                          className="w-full h-full"
                        />
                      </div>
                    )}
                    <div className="relative z-10 flex flex-col items-center gap-2 bg-black/55 px-4 py-3 rounded-xl">
                      <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                      <span className="text-xs font-medium text-slate-100 tabular-nums">
                        {connectionStatus === 'reconnecting'
                          ? t(lang, 'statusReconnecting')
                          : hasPlayedOnceRef.current
                            ? lang === 'ar'
                              ? 'جاري تحسين البث...'
                              : 'Buffering...'
                            : `${t(lang, 'statusConnecting')} (${elapsedSec}s)`}
                      </span>
                    </div>
                  </div>
                )}

                {expanded && connectionStatus === 'autoplay_blocked' && !errorMsg && (
                  <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={togglePlay}
                      className="w-16 h-16 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center hover:bg-amber-400 shadow-lg"
                    >
                      <Play className="w-7 h-7 fill-current ms-1" />
                    </button>
                    <span className="text-xs font-semibold text-white">{t(lang, 'statusAutoplayBlocked')}</span>
                  </div>
                )}

                {expanded && useYoutubeFallback && (
                  <div className="absolute top-3 start-3 rounded-lg bg-slate-950/90 border border-amber-500/40 px-3 py-1.5 flex items-center gap-2 text-xs text-amber-300">
                    <span>{t(lang, 'statusFallbackYoutube')}</span>
                    {media.streamUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setUseYoutubeFallback(false);
                          setReconnectCount((c) => c + 1);
                        }}
                        className="underline font-semibold text-white hover:text-amber-300"
                      >
                        {lang === 'ar' ? 'إعادة البث المباشر' : 'Retry Direct Stream'}
                      </button>
                    )}
                  </div>
                )}

                {expanded && errorMsg && !isExternalOnly && !isDashStream && (
                  <div className="absolute bottom-3 inset-x-3 rounded-lg bg-red-950/95 border border-red-700/70 p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      {faultLayer && (
                        <p className="text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-300">
                          {lang === 'ar' ? 'الطبقة المتأثرة: ' : 'Diagnosed Layer: '}
                          {FAULT_LAYER_LABELS[faultLayer][lang === 'ar' ? 'ar' : 'en']}
                        </p>
                      )}
                      <p className="text-xs text-red-100">{errorMsg}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setReconnectCount((c) => c + 1)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-white text-slate-950 text-xs font-semibold"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {lang === 'ar' ? 'إعادة الاتصال' : 'Reconnect'}
                      </button>
                      {officialHref && (
                        <a
                          href={officialHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-amber-500 text-slate-950 text-xs font-semibold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {t(lang, 'openOfficial')}
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Mini-player title button (only visible in mini mode) */}
              {!expanded && (
                <button
                  type="button"
                  onClick={() => onSetExpanded(true)}
                  className="text-start min-w-0 hover:opacity-80 flex-1"
                >
                  <p className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                    {title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {categoryLabel(lang, media.category)} · {media.providerName}
                    {activeResLabel ? ` · ${activeResLabel.split(' ')[0]}` : ''}
                    {startupTimeMs ? ` · ${formatDurationCompact(startupTimeMs)}` : ''}
                  </p>
                </button>
              )}

              {/* Seek Timeline Bar — VOD Only (auto-hides in Full-Screen Mode when idle) */}
              {expanded && isVod && !isYouTube && !isExternalOnly && !isDashStream && duration > 0 && Number.isFinite(duration) && (
                <div
                  className={
                    isAnyFullscreen
                      ? `absolute bottom-16 inset-x-3 z-30 rounded-xl bg-slate-950/90 border border-slate-700/80 px-3.5 py-2 flex items-center gap-3 text-xs font-mono text-slate-200 tabular-nums transition-opacity duration-300 ${
                          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
                        }`
                      : `rounded-xl bg-slate-900 border border-slate-800 px-3.5 py-2 flex items-center gap-3 text-xs font-mono text-slate-300 tabular-nums ${
                          viewMode === 'theatre' ? 'mx-2 sm:mx-0' : ''
                        }`
                  }
                >
                  <span>
                    {Math.floor(currentTime / 60)}:{String(Math.floor(currentTime % 60)).padStart(2, '0')}
                  </span>
                  <input
                    type="range"
                    aria-label="Seek timeline"
                    min={0}
                    max={duration}
                    value={currentTime}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    className={`flex-1 accent-amber-500 ${focusBtnClass}`}
                  />
                  <span>
                    {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, '0')}
                  </span>
                </div>
              )}

              {/* Expanded Unified Controls Bar (auto-hides smoothly in Full-Screen Mode) */}
              {expanded && (
                <div
                  className={
                    isAnyFullscreen
                      ? `absolute bottom-0 inset-x-0 z-30 bg-gradient-to-t from-black/95 via-slate-950/85 to-transparent px-3 py-3 flex flex-wrap items-center justify-between gap-2.5 transition-opacity duration-300 ${
                          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
                        }`
                      : `relative rounded-xl bg-slate-900 border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2.5 ${
                          viewMode === 'theatre' ? 'mx-2 sm:mx-0' : ''
                        }`
                  }
                >
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    {hasPrev && onPlayPrev && (
                      <button
                        type="button"
                        onClick={onPlayPrev}
                        aria-label={t(lang, 'prevItem')}
                        className="w-8 h-8 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-700"
                      >
                        <SkipBack className="w-4 h-4" />
                      </button>
                    )}

                    {isVod && !isYouTube && !isExternalOnly && !isDashStream && (
                      <button
                        type="button"
                        onClick={() => handleSkipSeconds(-10)}
                        aria-label="Rewind 10 seconds"
                        className="inline-flex items-center gap-0.5 px-2 h-9 rounded-lg bg-slate-800 text-slate-200 text-[11px] font-mono hover:bg-slate-700"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>10s</span>
                      </button>
                    )}

                    {!isYouTube && !isExternalOnly && !isDashStream && (
                      <>
                        <button
                          type="button"
                          onClick={togglePlay}
                          aria-label={isPlaying ? 'Pause' : 'Play'}
                          className="w-9 h-9 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center hover:bg-amber-400"
                        >
                          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                        </button>
                        <button
                          type="button"
                          onClick={handleStop}
                          aria-label={t(lang, 'stopPlayback')}
                          className="w-9 h-9 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-700"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                        </button>
                      </>
                    )}

                    {isVod && !isYouTube && !isExternalOnly && !isDashStream && (
                      <button
                        type="button"
                        onClick={() => handleSkipSeconds(10)}
                        aria-label="Forward 10 seconds"
                        className="inline-flex items-center gap-0.5 px-2 h-9 rounded-lg bg-slate-800 text-slate-200 text-[11px] font-mono hover:bg-slate-700"
                      >
                        <span>10s</span>
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {hasNext && onPlayNext && (
                      <button
                        type="button"
                        onClick={onPlayNext}
                        aria-label={t(lang, 'nextItem')}
                        className="w-8 h-8 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-700"
                      >
                        <SkipForward className="w-4 h-4" />
                      </button>
                    )}

                    {onNextEpisode && (
                      <button
                        type="button"
                        onClick={onNextEpisode}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-semibold hover:bg-amber-500/30"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                        <span>{nextEpisodeLabel || t(lang, 'nextEpisode')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setMuted((m) => !m)}
                      aria-label={muted ? 'Unmute' : 'Mute'}
                      className="w-9 h-9 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-700"
                    >
                      {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>

                    <input
                      type="range"
                      aria-label={t(lang, 'volume')}
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => {
                        setMuted(false);
                        setVolume(Number(e.target.value));
                      }}
                      className="w-16 sm:w-20 accent-amber-500"
                    />

                    <span
                      className={`text-xs font-mono font-semibold px-1.5 ${
                        connectionStatus === 'error'
                          ? 'text-red-400'
                          : connectionStatus === 'playing' || connectionStatus === 'fallback_youtube'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {connectionStatus === 'error'
                        ? t(lang, 'statusError')
                        : connectionStatus === 'stopped'
                          ? t(lang, 'stopPlayback')
                          : connectionStatus === 'reconnecting'
                            ? t(lang, 'statusReconnecting')
                            : connectionStatus === 'connecting'
                              ? `${t(lang, 'statusConnecting')} ${elapsedSec}s`
                              : connectionStatus === 'autoplay_blocked'
                                ? t(lang, 'statusAutoplayBlocked')
                                : connectionStatus === 'fallback_youtube'
                                  ? 'YouTube Live'
                                  : connectionStatus === 'external'
                                    ? lang === 'ar'
                                      ? 'مصدر رسمي خارجي'
                                      : 'Official External'
                                    : media.isLive
                                      ? `${t(lang, 'liveNow')} · ${t(lang, 'statusPlaying')}`
                                      : t(lang, 'statusPlaying')}
                    </span>
                  </div>

                  {/* Right Control Group: Speed, Quality, Audio Language, Subtitles, Diagnostics, Actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isVod && !isYouTube && !isExternalOnly && !isDashStream && (
                      <select
                        aria-label={t(lang, 'speed')}
                        value={playbackRate}
                        onChange={(e) => setPlaybackRate(Number(e.target.value))}
                        className="bg-slate-800 text-slate-200 text-xs rounded-lg px-2 py-1.5 border border-slate-700 font-mono"
                      >
                        {[0.5, 1, 1.25, 1.5, 2].map((r) => (
                          <option key={r} value={r}>
                            {r}x
                          </option>
                        ))}
                      </select>
                    )}

                    {/* Professional Quality Control Menu (Real manifest variants ONLY + Data Saver) */}
                    {!isAudioOnly && !isYouTube && !isExternalOnly && !isDashStream && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenMenu((m) => (m === 'quality' ? 'none' : 'quality'))}
                          aria-label={t(lang, 'quality')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            openMenu === 'quality' || localDataSaver
                              ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                              : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span className="font-mono">{qualityBadgeText}</span>
                        </button>

                        {openMenu === 'quality' && (
                          <div className="absolute bottom-11 end-0 z-50 w-64 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl p-2 space-y-1">
                            <div className="px-2 py-1 border-b border-slate-800 flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-white">
                                {lang === 'ar' ? 'جودة البث الحقيقية' : 'Real Stream Quality'}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                {qualities.length > 1 ? `${qualities.length - 1} tiers` : 'Single'}
                              </span>
                            </div>

                            {/* Data-Saver Mode toggle (caps <=480p live without stream restart!) */}
                            <button
                              type="button"
                              onClick={() => setLocalDataSaver((prev) => !prev)}
                              className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs hover:bg-slate-800 text-start"
                            >
                              <span className="flex items-center gap-2 text-slate-200">
                                <Gauge className="w-3.5 h-3.5 text-amber-400" />
                                <span>{lang === 'ar' ? 'وضع توفير البيانات (≤480p)' : 'Data-Saver Mode (≤480p)'}</span>
                              </span>
                              <span
                                className={`text-[10px] font-mono font-bold ${
                                  localDataSaver ? 'text-emerald-400' : 'text-slate-500'
                                }`}
                              >
                                {localDataSaver ? 'ON' : 'OFF'}
                              </span>
                            </button>

                            <div className="border-t border-slate-800 pt-1 max-h-56 overflow-y-auto space-y-0.5">
                              {qualities.length === 0 ? (
                                <p className="px-2.5 py-2 text-[11px] text-slate-400">
                                  {lang === 'ar'
                                    ? 'المصدر يبث بجودة واحدة أو قيد التحميل.'
                                    : 'Single-quality stream or loading variants.'}
                                </p>
                              ) : (
                                qualities.map((q) => {
                                  const isSelected = selectedQuality === q.index;
                                  return (
                                    <button
                                      key={q.index}
                                      type="button"
                                      onClick={() => handleQualityChange(q.index)}
                                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-start ${
                                        isSelected
                                          ? 'bg-amber-500/20 text-amber-300 font-semibold'
                                          : 'text-slate-200 hover:bg-slate-800'
                                      }`}
                                    >
                                        <div className="min-w-0">
                                          <p className="truncate">{q.isAuto ? q.label : q.resolutionLabel || q.label}</p>
                                          {!q.isAuto && (q.bitrateLabel || q.frameRateLabel || q.videoRangeLabel) && (
                                            <p className="text-[10px] font-mono text-slate-400">
                                              {[q.bitrateLabel, q.frameRateLabel, q.videoRangeLabel]
                                                .filter(Boolean)
                                                .join(' · ')}
                                            </p>
                                          )}
                                          {q.isAuto && activeResLabel && (
                                            <p className="text-[10px] font-mono text-slate-400">
                                              Active:{' '}
                                              {[
                                                activeResLabel,
                                                activeBitrateLabel,
                                                activeFrameRateLabel,
                                                activeVideoRangeLabel,
                                              ]
                                                .filter(Boolean)
                                                .join(' · ')}
                                            </p>
                                          )}
                                        </div>
                                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Real Audio Language Track Selector (only shown when broadcaster provides tracks) */}
                    {audioTracks.length > 0 && !isYouTube && !isExternalOnly && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenMenu((m) => (m === 'audio' ? 'none' : 'audio'))}
                          aria-label={lang === 'ar' ? 'لغة الصوت' : 'Audio language'}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-xs hover:bg-slate-700"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{lang === 'ar' ? 'الصوت' : 'Audio'}</span>
                        </button>
                        {openMenu === 'audio' && (
                          <div className="absolute bottom-11 end-0 z-50 w-48 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl p-2 space-y-1">
                            <p className="px-2 py-1 text-[11px] font-semibold text-white border-b border-slate-800">
                              {lang === 'ar' ? 'المسار الصوتي' : 'Audio Track'}
                            </p>
                            {audioTracks.map((tr) => (
                              <button
                                key={tr.id}
                                type="button"
                                onClick={() => handleAudioTrackChange(tr.id)}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs ${
                                  selectedAudioTrack === tr.id
                                    ? 'bg-amber-500/20 text-amber-300 font-semibold'
                                    : 'text-slate-200 hover:bg-slate-800'
                                }`}
                              >
                                <span className="truncate">{tr.label}</span>
                                {selectedAudioTrack === tr.id && <Check className="w-3.5 h-3.5" />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Real Subtitles / CC Selector */}
                    {hasAnySubtitles && !isAudioOnly && !isYouTube && !isExternalOnly && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            subtitleTracks.length > 0
                              ? setOpenMenu((m) => (m === 'subtitles' ? 'none' : 'subtitles'))
                              : setSubtitlesOn((s) => !s)
                          }
                          aria-label={t(lang, 'subtitles')}
                          className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border ${
                            subtitlesOn
                              ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                              : 'bg-slate-800 text-slate-200 border-slate-700'
                          }`}
                        >
                          <Captions className="w-3.5 h-3.5" />
                          <span>CC</span>
                        </button>
                        {openMenu === 'subtitles' && subtitleTracks.length > 0 && (
                          <div className="absolute bottom-11 end-0 z-50 w-48 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl p-2 space-y-1">
                            <p className="px-2 py-1 text-[11px] font-semibold text-white border-b border-slate-800">
                              {lang === 'ar' ? 'الترجمة' : 'Subtitles'}
                            </p>
                            <button
                              type="button"
                              onClick={() => handleSubtitleTrackChange(-1)}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs ${
                                selectedSubtitleTrack === -1
                                  ? 'bg-amber-500/20 text-amber-300 font-semibold'
                                  : 'text-slate-200 hover:bg-slate-800'
                              }`}
                            >
                              <span>Off</span>
                              {selectedSubtitleTrack === -1 && <Check className="w-3.5 h-3.5" />}
                            </button>
                            {subtitleTracks.map((tr) => (
                              <button
                                key={tr.id}
                                type="button"
                                onClick={() => handleSubtitleTrackChange(tr.id)}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs ${
                                  selectedSubtitleTrack === tr.id
                                    ? 'bg-amber-500/20 text-amber-300 font-semibold'
                                    : 'text-slate-200 hover:bg-slate-800'
                                }`}
                              >
                                <span className="truncate">{tr.label}</span>
                                {selectedSubtitleTrack === tr.id && <Check className="w-3.5 h-3.5" />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Channel Info & Live Playback Diagnostics */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setOpenMenu((m) => (m === 'info' ? 'none' : 'info'))}
                        aria-label="Channel info and diagnostics"
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                          openMenu === 'info'
                            ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                            : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        <Info className="w-4 h-4" />
                      </button>
                      {openMenu === 'info' && (
                        <div className="absolute bottom-11 end-0 z-50 w-72 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl p-3 space-y-2 text-xs">
                          <p className="font-semibold text-white flex items-center gap-1.5 border-b border-slate-800 pb-1.5">
                            <Activity className="w-3.5 h-3.5 text-amber-400" />
                            {lang === 'ar' ? 'معلومات القناة والتشخيص' : 'Channel Info & Diagnostics'}
                          </p>
                          <dl className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                            <dt className="text-slate-400">Provider</dt>
                            <dd className="text-slate-200 text-end truncate">{media.providerName}</dd>
                            <dt className="text-slate-400">Format</dt>
                            <dd className="font-mono text-amber-300 text-end uppercase">{detectedFormat}</dd>
                            <dt className="text-slate-400">Startup</dt>
                            <dd className="font-mono text-slate-200 text-end">{formatDurationCompact(startupTimeMs)}</dd>
                            <dt className="text-slate-400">Active Tier</dt>
                            <dd className="font-mono text-slate-200 text-end">{activeResLabel || '—'}</dd>
                            <dt className="text-slate-400">Bitrate</dt>
                            <dd className="font-mono text-slate-200 text-end">{activeBitrateLabel || '—'}</dd>
                            {activeFrameRateLabel && (
                              <>
                                <dt className="text-slate-400">Frame Rate</dt>
                                <dd className="font-mono text-slate-200 text-end">{activeFrameRateLabel}</dd>
                              </>
                            )}
                            {activeVideoRangeLabel && (
                              <>
                                <dt className="text-slate-400">Dynamic Range</dt>
                                <dd className="font-mono text-amber-300 text-end">{activeVideoRangeLabel}</dd>
                              </>
                            )}
                            <dt className="text-slate-400">Buffer</dt>
                            <dd className="font-mono text-slate-200 text-end">{bufferSeconds > 0 ? `${bufferSeconds}s` : '—'}</dd>
                            <dt className="text-slate-400">Interruptions</dt>
                            <dd className="font-mono text-slate-200 text-end">{interruptionCount}</dd>
                          </dl>
                          {faultLayer && (
                            <p className="text-[11px] text-amber-300 pt-1 border-t border-slate-800">
                              {FAULT_LAYER_LABELS[faultLayer][lang === 'ar' ? 'ar' : 'en']}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {canSwitchAlternative && (
                      <button
                        type="button"
                        onClick={handleSwitchAlternative}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                          useAltStream || useYoutubeFallback
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t(lang, 'altStream')}</span>
                      </button>
                    )}

                    {isVod && media.isDownloadable && !isYouTube && !isExternalOnly && (
                      <button
                        type="button"
                        disabled={downloading}
                        onClick={handleAuthorizedDownload}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t(lang, 'downloadMedia')}</span>
                      </button>
                    )}

                    {!isAudioOnly && !isYouTube && !isExternalOnly && !isDashStream && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setZoomMode((z) => (z === 'contain' ? 'cover' : z === 'cover' ? 'zoom' : 'contain'))
                          }
                          aria-label={t(lang, 'zoom')}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs hover:bg-slate-700"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>{zoomMode === 'contain' ? 'Fit' : zoomMode === 'cover' ? 'Fill' : '1.25x'}</span>
                        </button>
                        <button
                          type="button"
                          data-testid="aspect-ratio-toggle"
                          onClick={() => {
                            const order: Array<'auto' | '16:9' | '4:3' | '21:9' | '9:16'> = ['auto', '16:9', '4:3', '21:9', '9:16'];
                            setAspectRatio((prev) => {
                              const next = order[(order.indexOf(prev) + 1) % order.length];
                              showHud(
                                lang === 'ar'
                                  ? `نسبة العرض: ${next === 'auto' ? 'تلقائي' : next}`
                                  : `Aspect Ratio: ${next === 'auto' ? 'Auto' : next}`,
                              );
                              return next;
                            });
                          }}
                          title={lang === 'ar' ? 'تغيير نسبة العرض (Auto / 16:9 / 4:3 / 21:9 / 9:16)' : 'Aspect Ratio (Auto / 16:9 / 4:3 / 21:9 / 9:16)'}
                          aria-label={lang === 'ar' ? 'نسبة العرض' : 'Aspect Ratio'}
                          className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs hover:bg-slate-700 ${
                            aspectRatio !== 'auto'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-slate-800 text-slate-200'
                          }`}
                        >
                          <RectangleHorizontal className="w-3.5 h-3.5" />
                          <span>{aspectRatio === 'auto' ? 'Auto' : aspectRatio}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handlePiP}
                          aria-label="Picture in Picture"
                          className="w-8 h-8 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-700"
                        >
                          <PictureInPicture2 className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        void handleCastRemote();
                      }}
                      title={lang === 'ar' ? 'بث إلى Chromecast / AirPlay' : 'Cast to Chromecast / AirPlay'}
                      aria-label={lang === 'ar' ? 'بث إلى جهاز خارجي' : 'Cast to TV or remote display'}
                      className="w-8 h-8 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-700"
                    >
                      <Cast className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setUseYoutubeFallback(false);
                        setReconnectCount((c) => c + 1);
                      }}
                      aria-label="Reconnect stream"
                      className="w-8 h-8 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-700"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        void handleToggleTheatre();
                      }}
                      title={lang === 'ar' ? 'وضع المسرح (T)' : 'Theatre Mode (T)'}
                      aria-label={lang === 'ar' ? 'وضع المسرح' : 'Theatre mode'}
                      aria-pressed={viewMode === 'theatre' && !isAnyFullscreen}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center ${focusBtnClass} ${
                        viewMode === 'theatre' && !isAnyFullscreen
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      <RectangleHorizontal className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        void handleFullscreen();
                      }}
                      title={isAnyFullscreen ? (lang === 'ar' ? 'إنهاء ملء الشاشة (Esc)' : 'Exit Full-Screen (Esc)') : lang === 'ar' ? 'ملء الشاشة (F)' : 'Full-Screen (F)'}
                      aria-label={isAnyFullscreen ? (lang === 'ar' ? 'إنهاء ملء الشاشة' : 'Exit full-screen') : t(lang, 'fullscreen')}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center ${focusBtnClass} ${
                        isAnyFullscreen
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      {isAnyFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleFavorite(media.id)}
                      aria-label={t(lang, 'favourites')}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                        isFavorite ? 'bg-red-500/20 text-red-400' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleSave(media.id)}
                      aria-label={t(lang, 'save')}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                        isSaved ? 'bg-amber-500/20 text-amber-400' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={handleShare}
                      aria-label={t(lang, 'share')}
                      className="w-8 h-8 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center hover:bg-slate-700"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>

                    {officialHref && (
                      <a
                        href={officialHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 text-amber-400 text-xs font-medium hover:bg-slate-700"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{t(lang, 'openOfficial')}</span>
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Description + Live Comments (hidden in Full-Screen; stacked below in Theatre; right rail in Normal) */}
            {expanded && !isAnyFullscreen && (
              <div
                className={`rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-col gap-4 ${
                  viewMode === 'theatre' ? 'max-w-5xl w-full mx-auto max-h-[420px]' : 'max-h-[540px]'
                }`}
              >
                <div>
                  <p className="text-sm text-slate-300">
                    {lang === 'ar' ? media.descriptionAr || media.description : media.description}
                  </p>
                  <p className="mt-2 text-xs text-slate-400 tabular-nums">
                    {media.language} · {media.viewsCount} {lang === 'ar' ? 'مشاهدة' : 'plays'}
                    {startupTimeMs ? ` · ${lang === 'ar' ? 'البدء' : 'Start'} ${formatDurationCompact(startupTimeMs)}` : ''}
                  </p>
                  <p className="mt-1.5 text-[11px] font-mono text-slate-500">
                    {lang === 'ar'
                      ? 'الاختصارات: Space/K تشغيل · T مسرح · F ملء الشاشة · M كتم · ↑↓ الصوت · ←→ تقديم/ترجيع · Esc خروج'
                      : 'Shortcuts: Space/K Play · T Theatre · F Full-Screen · M Mute · ↑↓ Volume · ←→ Seek · Esc Exit'}
                  </p>
                </div>

                <div className="border-t border-slate-800 pt-3 flex-1 flex flex-col min-h-0">
                  <h3 className="text-sm font-display font-semibold text-white flex items-center gap-2 mb-3">
                    <MessageSquare className="w-4 h-4 text-amber-400" />
                    {t(lang, 'comments')} ({comments.length})
                  </h3>

                  <div className="flex-1 overflow-y-auto space-y-2.5 pe-1 mb-3">
                    {loadingComments ? (
                      <p className="text-xs text-slate-400">{t(lang, 'loading')}</p>
                    ) : comments.length === 0 ? (
                      <p className="text-xs text-slate-400">{t(lang, 'noComments')}</p>
                    ) : (() => {
                      const knownIds = new Set(comments.map((c) => c.id));
                      const childrenMap = new Map<string, CommentItem[]>();
                      for (const item of comments) {
                        if (item.parentId && knownIds.has(item.parentId) && item.parentId !== item.id) {
                          const arr = childrenMap.get(item.parentId) || [];
                          arr.push(item);
                          childrenMap.set(item.parentId, arr);
                        }
                      }
                      const roots = comments.filter(
                        (c) => !c.parentId || !knownIds.has(c.parentId) || c.parentId === c.id,
                      );
                      const visited = new Set<string>();
                      const renderNode = (c: CommentItem, depth: number): React.ReactNode => {
                        if (visited.has(c.id)) return null;
                        visited.add(c.id);
                        const replies = childrenMap.get(c.id) || [];
                        return (
                          <div key={c.id} className={depth > 0 ? 'ms-4 ps-2.5 border-s-2 border-amber-500/30 space-y-1.5' : 'space-y-1.5'}>
                            <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-2.5">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <div className="min-w-0 truncate">
                                  <span className="font-semibold text-amber-300">{c.authorName}</span>{' '}
                                  <span className="text-slate-500">@{c.authorUsername}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setReplyingTo(c)}
                                  className="shrink-0 text-[11px] font-semibold text-amber-400 hover:underline"
                                >
                                  {lang === 'ar' ? 'رد' : 'Reply'}
                                </button>
                              </div>
                              <p className="mt-1 text-xs text-slate-200 break-words">{c.content}</p>
                            </div>
                            {replies.map((r) => renderNode(r, depth + 1))}
                          </div>
                        );
                      };
                      return roots.map((c) => renderNode(c, 0));
                    })()}
                  </div>

                  {replyingTo && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-amber-500/15 border border-amber-500/40 px-2.5 py-1 text-[11px] text-amber-200">
                      <span className="truncate">
                        {lang === 'ar' ? `الرد على @${replyingTo.authorUsername}` : `Replying to @${replyingTo.authorUsername}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplyingTo(null)}
                        className="font-semibold hover:underline shrink-0"
                      >
                        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!user) {
                        onOpenAuth();
                        return;
                      }
                      const text = commentText.trim();
                      if (!text) return;
                      try {
                        const res = await apiRequest<{ comment: CommentItem }>('/api/social/comments', {
                          method: 'POST',
                          body: JSON.stringify({
                            mediaId: media.id,
                            parentId: replyingTo?.id || null,
                            content: text,
                          }),
                        });
                        setComments((prev) => [...prev, res.comment]);
                        setCommentText('');
                        setReplyingTo(null);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Failed to post comment');
                      }
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder={
                        replyingTo
                          ? lang === 'ar'
                            ? `اكتب رداً على @${replyingTo.authorUsername}...`
                            : `Write a reply to @${replyingTo.authorUsername}...`
                          : t(lang, 'writeComment')
                      }
                      className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="submit"
                      aria-label={t(lang, 'send')}
                      className="px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>

          {/* Mini-Player Right Controls (visible ONLY in Mini mode) */}
          {!expanded && (
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {hasPrev && onPlayPrev && (
                <button
                  type="button"
                  onClick={onPlayPrev}
                  aria-label={t(lang, 'prevItem')}
                  className="hidden sm:flex w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 items-center justify-center"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
              )}
              {!isYouTube && !isExternalOnly && !isDashStream && (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-9 h-9 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center hover:bg-amber-400"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                </button>
              )}
              {hasNext && onPlayNext && (
                <button
                  type="button"
                  onClick={onPlayNext}
                  aria-label={t(lang, 'nextItem')}
                  className="hidden sm:flex w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 items-center justify-center"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="hidden sm:flex w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 items-center justify-center"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => onSetExpanded(true)}
                aria-label="Expand player"
                className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-medium hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                {lang === 'ar' ? 'فتح المشغل' : 'Expand'}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label={t(lang, 'closePlayer')}
                className="w-9 h-9 rounded-lg text-slate-500 hover:text-red-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
