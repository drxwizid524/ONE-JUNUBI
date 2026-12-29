/**
 * Pure streaming engine helpers for instant TV/live playback, real broadcaster
 * quality parsing, Data-Saver level capping, DASH detection, and reconnect backoff.
 *
 * Strictly never invents resolution or bitrate variants that are not present
 * in the broadcaster's actual manifest.
 */

export type StreamFormat = 'hls' | 'dash' | 'mp4' | 'audio' | 'youtube' | 'external';

export interface RawHlsLevel {
  height?: number;
  width?: number;
  bitrate?: number;
  name?: string;
  frameRate?: number;
  videoRange?: string;
}

export interface ParsedQualityOption {
  /** -1 represents Auto ABR, otherwise the exact index into Hls.levels */
  index: number;
  /** Short menu label, e.g. "Auto Quality" or "1080p Full HD" */
  label: string;
  /** Resolution tier strictly from manifest height, e.g. "1080p Full HD", or "" if audio/unknown */
  resolutionLabel: string;
  /** Actual bitrate formatted strictly from manifest bitrate, e.g. "6.32 Mbps" or "884 kbps" */
  bitrateLabel: string;
  /** Actual frame rate declared in manifest (e.g. "50 fps", "29.97 fps"), or "" if absent */
  frameRateLabel: string;
  /** Actual dynamic range declared in manifest ("HDR" / "HLG" / "SDR"), or "" if absent */
  videoRangeLabel: string;
  height: number;
  bitrate: number;
  frameRate: number;
  isAuto: boolean;
}

export interface StreamPlaybackMetrics {
  startupTimeMs: number | null;
  interruptionCount: number;
  bufferSeconds: number;
  activeResolution: string;
  activeBitrate: string;
}

export const SLOW_STARTUP_THRESHOLD_MS = 4000;
export const MAX_AUTO_RECOVERIES = 2;

export function detectStreamFormat(url: string, explicitKind?: string): StreamFormat {
  const cleanUrl = (url || '').trim().toLowerCase();
  if (explicitKind === 'youtube' || cleanUrl.includes('youtube.com/') || cleanUrl.includes('youtu.be/')) {
    return 'youtube';
  }
  if (explicitKind === 'external' || !cleanUrl) {
    return 'external';
  }
  // Detect MPEG-DASH manifests honestly so we do not feed them to hls.js
  if (
    explicitKind === 'dash' ||
    cleanUrl.includes('.mpd?') ||
    cleanUrl.endsWith('.mpd') ||
    cleanUrl.includes('/dash/') && cleanUrl.includes('manifest')
  ) {
    return 'dash';
  }
  if (explicitKind === 'hls' || cleanUrl.includes('.m3u8')) {
    return 'hls';
  }
  if (
    explicitKind === 'audio' ||
    cleanUrl.endsWith('.mp3') ||
    cleanUrl.endsWith('.aac') ||
    cleanUrl.endsWith('.ogg') ||
    cleanUrl.includes('icecast') ||
    cleanUrl.includes('shoutcast') ||
    cleanUrl.includes('streamtheworld')
  ) {
    return 'audio';
  }
  if (explicitKind === 'mp4' || cleanUrl.endsWith('.mp4') || cleanUrl.endsWith('.webm')) {
    return 'mp4';
  }
  return 'external';
}

export function formatBitrateLabel(bps: number | undefined | null): string {
  const val = Number(bps || 0);
  if (!Number.isFinite(val) || val <= 0) return '';
  if (val >= 1_000_000) {
    const mbps = val / 1_000_000;
    return `${mbps >= 10 ? mbps.toFixed(1) : mbps.toFixed(2)} Mbps`;
  }
  return `${Math.round(val / 1000)} kbps`;
}

export function getResolutionTierLabel(height: number | undefined | null): string {
  const h = Math.round(Number(height || 0));
  if (!Number.isFinite(h) || h <= 0) return '';
  if (h >= 2100) return `${h}p 4K UHD`;
  if (h >= 1400) return `${h}p QHD`;
  if (h >= 1000) return `${h}p Full HD`;
  if (h >= 700) return `${h}p HD`;
  if (h >= 540) return `${h}p SD`;
  if (h >= 460) return `${h}p SD`;
  if (h >= 340) return `${h}p`;
  if (h >= 220) return `${h}p`;
  return `${h}p`;
}

export function formatFrameRateLabel(fps: number | undefined | null): string {
  const val = Number(fps || 0);
  if (!Number.isFinite(val) || val <= 0) return '';
  if (Math.abs(val - Math.round(val)) < 0.01) return `${Math.round(val)} fps`;
  return `${val.toFixed(2)} fps`;
}

export function formatVideoRangeLabel(videoRange: string | undefined | null): string {
  const vr = (videoRange || '').trim().toUpperCase();
  if (!vr) return '';
  if (vr === 'PQ') return 'HDR10';
  if (vr === 'HLG') return 'HLG HDR';
  if (vr === 'SDR') return 'SDR';
  return vr;
}

/**
 * Converts actual HLS manifest levels into deduplicated, highest-to-lowest
 * quality options without inventing any missing resolution tier, HDR, or fps.
 */
export function buildQualityOptions(levels: RawHlsLevel[], autoLabel = 'Auto Quality'): ParsedQualityOption[] {
  const autoOption: ParsedQualityOption = {
    index: -1,
    label: autoLabel,
    resolutionLabel: '',
    bitrateLabel: '',
    frameRateLabel: '',
    videoRangeLabel: '',
    height: 0,
    bitrate: 0,
    frameRate: 0,
    isAuto: true,
  };

  if (!Array.isArray(levels) || levels.length === 0) {
    return [autoOption];
  }

  // Deduplicate identical height+bitrate buckets (common in dual-CDN manifests like France 24)
  const bestByKey = new Map<string, ParsedQualityOption>();

  levels.forEach((lvl, idx) => {
    const height = Math.max(0, Math.round(Number(lvl?.height || 0)));
    const bitrate = Math.max(0, Math.round(Number(lvl?.bitrate || 0)));
    const frameRate = Number(lvl?.frameRate || 0) > 0 ? Number(lvl.frameRate) : 0;
    const resolutionLabel = getResolutionTierLabel(height);
    const bitrateLabel = formatBitrateLabel(bitrate);
    const frameRateLabel = formatFrameRateLabel(frameRate);
    const videoRangeLabel = formatVideoRangeLabel(lvl?.videoRange);

    // Group near-identical bitrate renditions at the same height
    const bitrateBucket = bitrate > 0 ? Math.round(bitrate / 100_000) : 0;
    const key = height > 0 ? `h${height}-b${bitrateBucket}` : `b${bitrateBucket}`;

    const label = resolutionLabel || bitrateLabel || `Stream ${idx + 1}`;
    const candidate: ParsedQualityOption = {
      index: idx,
      label,
      resolutionLabel,
      bitrateLabel,
      frameRateLabel,
      videoRangeLabel,
      height,
      bitrate,
      frameRate,
      isAuto: false,
    };

    const existing = bestByKey.get(key);
    if (!existing || candidate.bitrate > existing.bitrate) {
      bestByKey.set(key, candidate);
    }
  });

  const sorted = Array.from(bestByKey.values()).sort((a, b) => {
    if (b.height !== a.height) return b.height - a.height;
    return b.bitrate - a.bitrate;
  });

  return [autoOption, ...sorted];
}

/**
 * Picks the optimal maximum HLS level index for Data-Saver Mode (<=480p or <=1.3 Mbps)
 * so the player caps ABR smoothly without reloading or restarting the stream.
 */
export function pickDataSaverCapLevel(levels: RawHlsLevel[]): number {
  if (!Array.isArray(levels) || levels.length === 0) return -1;
  let bestIdx = 0;
  let bestScore = -1;
  let lowestIdx = 0;
  let lowestBitrate = Number.POSITIVE_INFINITY;

  levels.forEach((lvl, idx) => {
    const h = Number(lvl?.height || 0);
    const b = Number(lvl?.bitrate || 0);
    if (b > 0 && b < lowestBitrate) {
      lowestBitrate = b;
      lowestIdx = idx;
    }
    const withinBudget = (h > 0 && h <= 480) || (h === 0 && b > 0 && b <= 1_300_000);
    if (withinBudget) {
      const score = h > 0 ? h * 1000 + b / 1000 : b / 1000;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }
  });

  return bestScore >= 0 ? bestIdx : lowestIdx;
}

export function getReconnectBackoffMs(attempt: number): number {
  const safe = Math.max(0, Math.floor(attempt));
  const schedule = [700, 1500, 3000, 5000];
  return schedule[Math.min(safe, schedule.length - 1)];
}

export function isSlowStartup(ms: number | null | undefined): boolean {
  return typeof ms === 'number' && Number.isFinite(ms) && ms >= SLOW_STARTUP_THRESHOLD_MS;
}

export function formatDurationCompact(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function extractOriginSafe(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    // ignore malformed URL
  }
  return '';
}

/**
 * Balanced HLS.js configuration tuned for fast initial startup and uninterrupted
 * live television playback (avoids aggressive LL-HLS stalls on standard HLS CDNs).
 */
export function createOptimalHlsConfig(lowDataMode: boolean) {
  return {
    enableWorker: true,
    lowLatencyMode: false,
    startLevel: lowDataMode ? 0 : -1,
    capLevelToPlayerSize: true,
    maxBufferLength: lowDataMode ? 18 : 30,
    maxMaxBufferLength: lowDataMode ? 36 : 60,
    backBufferLength: 20,
    maxBufferHole: 0.5,
    highBufferWatchdogPeriod: 2,
    nudgeMaxRetry: 5,
    manifestLoadingTimeOut: 9000,
    manifestLoadingMaxRetry: 3,
    manifestLoadingRetryDelay: 700,
    levelLoadingTimeOut: 9000,
    levelLoadingMaxRetry: 2,
    levelLoadingRetryDelay: 700,
    fragLoadingTimeOut: 12000,
    fragLoadingMaxRetry: 3,
    fragLoadingRetryDelay: 700,
    abrEwmaDefaultEstimate: lowDataMode ? 650_000 : 1_800_000,
    abrBandWidthUpFactor: 0.75,
  };
}
