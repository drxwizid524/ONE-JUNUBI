import type { ContinueWatchingItem, MediaItem } from '../shared/types.ts';

const STORAGE_KEY = 'one_junubi_continue_watching_v1';
export const MIN_RESUME_SECONDS = 5;
export const COMPLETED_PERCENT_THRESHOLD = 95;
export const MAX_CONTINUE_ITEMS = 12;

/**
 * Strictly determines whether a media item supports playback resume.
 * Live TV, live radio, and external web portals NEVER enter Continue Watching.
 */
export function isResumableMedia(
  item: { isLive?: boolean; category: MediaItem['category']; playbackKind: MediaItem['playbackKind'] } | null | undefined,
): boolean {
  if (!item) return false;
  if (item.isLive) return false;
  if (item.playbackKind === 'external') return false;
  if (item.category === 'tv' || item.category === 'radio' || item.category === 'event') return false;
  return true;
}

export function formatResumeTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

export function computeProgressPercent(progressSeconds: number, durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  if (!Number.isFinite(progressSeconds) || progressSeconds <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((progressSeconds / durationSeconds) * 100)));
}

export function buildContinueWatchingEntry(
  media: MediaItem,
  progressSeconds: number,
  durationSeconds: number,
  updatedAt = new Date().toISOString(),
): ContinueWatchingItem | null {
  if (!isResumableMedia(media)) return null;
  const pos = Math.floor(Number.isFinite(progressSeconds) ? progressSeconds : 0);
  const dur = Math.floor(Number.isFinite(durationSeconds) ? durationSeconds : 0);
  if (pos < MIN_RESUME_SECONDS) return null;
  const percent = computeProgressPercent(pos, dur);
  if (dur > 0 && percent >= COMPLETED_PERCENT_THRESHOLD) return null;
  return {
    mediaId: media.id,
    title: media.title,
    titleAr: media.titleAr || media.title,
    category: media.category,
    region: media.region,
    country: media.country,
    countryAr: media.countryAr || media.country,
    providerName: media.providerName,
    thumbnailUrl: media.thumbnailUrl || '',
    playbackKind: media.playbackKind,
    streamUrl: media.streamUrl,
    fallbackUrl: media.fallbackUrl,
    youtubeId: media.youtubeId,
    description: media.description,
    descriptionAr: media.descriptionAr || media.description,
    language: media.language,
    artistOrHost: media.artistOrHost,
    progressSeconds: pos,
    durationSeconds: dur,
    percent,
    updatedAt,
  };
}

export function continueWatchingToMediaItem(entry: ContinueWatchingItem): MediaItem {
  return {
    id: entry.mediaId,
    title: entry.title,
    titleAr: entry.titleAr || entry.title,
    category: entry.category,
    region: entry.region,
    country: entry.country,
    countryAr: entry.countryAr || entry.country,
    language: entry.language || 'English',
    artistOrHost: entry.artistOrHost || entry.providerName,
    description: entry.description || '',
    descriptionAr: entry.descriptionAr || entry.description || '',
    streamUrl: entry.streamUrl,
    fallbackUrl: entry.fallbackUrl,
    youtubeId: entry.youtubeId,
    playbackKind: entry.playbackKind,
    providerName: entry.providerName,
    isLive: false,
    isVip: false,
    isFeatured: false,
    isActive: true,
    viewsCount: 0,
    createdAt: entry.updatedAt,
    thumbnailUrl: entry.thumbnailUrl || '',
  };
}

export function loadLocalContinueWatching(): ContinueWatchingItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is ContinueWatchingItem => Boolean(x && typeof x.mediaId === 'string' && isResumableMedia(x)))
      .slice(0, MAX_CONTINUE_ITEMS);
  } catch {
    return [];
  }
}

export function saveLocalContinueWatching(items: ContinueWatchingItem[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_CONTINUE_ITEMS)));
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertContinueWatchingList(
  existing: ContinueWatchingItem[],
  media: MediaItem,
  progressSeconds: number,
  durationSeconds: number,
  updatedAt = new Date().toISOString(),
): ContinueWatchingItem[] {
  if (!isResumableMedia(media)) return existing;
  const pos = Math.floor(Number.isFinite(progressSeconds) ? progressSeconds : 0);
  const dur = Math.floor(Number.isFinite(durationSeconds) ? durationSeconds : 0);
  const percent = computeProgressPercent(pos, dur);
  if (dur > 0 && percent >= COMPLETED_PERCENT_THRESHOLD) {
    return existing.filter((i) => i.mediaId !== media.id);
  }
  const entry = buildContinueWatchingEntry(media, pos, dur, updatedAt);
  if (!entry) return existing;
  const filtered = existing.filter((i) => i.mediaId !== media.id);
  return [entry, ...filtered].slice(0, MAX_CONTINUE_ITEMS);
}

export function removeFromContinueWatchingList(
  existing: ContinueWatchingItem[],
  mediaId: string,
): ContinueWatchingItem[] {
  return existing.filter((i) => i.mediaId !== mediaId);
}

export function mergeContinueWatchingLists(
  serverItems: ContinueWatchingItem[],
  localItems: ContinueWatchingItem[],
): ContinueWatchingItem[] {
  const byId = new Map<string, ContinueWatchingItem>();
  for (const item of [...serverItems, ...localItems]) {
    if (!item || !isResumableMedia(item)) continue;
    const prev = byId.get(item.mediaId);
    if (!prev || String(item.updatedAt) >= String(prev.updatedAt)) {
      byId.set(item.mediaId, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, MAX_CONTINUE_ITEMS);
}
