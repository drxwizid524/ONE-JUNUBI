import type {
  CommunityPage,
  MediaCategory,
  MediaItem,
  MediaRegion,
  PermissionStatus,
  PlaybackKind,
  PublicCreator,
  SearchResultsBundle,
} from './types.ts';

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/assets/')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractYouTubeId(input: string): string {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (host.includes('youtu.be')) {
      const id = url.pathname.replace(/^\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }
      const parts = url.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'live' || p === 'shorts');
      if (embedIdx >= 0 && parts[embedIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return '';
  }
  return '';
}

export function buildYouTubeEmbedUrl(youtubeIdOrUrl: string, autoplay = true): string {
  const id = extractYouTubeId(youtubeIdOrUrl);
  if (!id) return '';
  const params = new URLSearchParams({
    autoplay: autoplay ? '1' : '0',
    rel: '0',
    modestbranding: '1',
    enablejsapi: '1',
  });
  return `https://www.youtube-nocookie.com/embed/${id}?${params.toString()}`;
}

export function inferPlaybackKind(streamUrl: string, category: MediaCategory, youtubeId?: string): PlaybackKind {
  const lower = (streamUrl || '').toLowerCase().trim();
  if (lower.includes('.m3u8')) return 'hls';
  if (lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.endsWith('.mov') || lower.includes('gtv-videos-bucket')) {
    return 'mp4';
  }
  if (
    lower.endsWith('.mp3') ||
    lower.endsWith('.aac') ||
    lower.endsWith('.ogg') ||
    lower.includes('ice') ||
    lower.includes('radio.mp3') ||
    (lower &&
      !lower.includes('youtube.com') &&
      !lower.includes('youtu.be') &&
      (category === 'radio' || category === 'music' || category === 'podcast'))
  ) {
    return 'audio';
  }
  if (youtubeId && extractYouTubeId(youtubeId)) return 'youtube';
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
  if (category === 'radio' || category === 'music' || category === 'podcast') {
    return lower ? 'audio' : 'external';
  }
  return 'external';
}

export function derivePermissionStatus(params: {
  playbackKind?: PlaybackKind;
  isPlayable?: boolean;
  streamHealth?: 'verified' | 'intermittent' | 'untested' | 'failed' | 'external_only' | 'duplicate' | 'retired';
  streamUrl?: string;
  youtubeId?: string;
  watchProviders?: string[];
  providerName?: string;
  isVip?: boolean;
}): PermissionStatus {
  const providersText = [...(params.watchProviders ?? []), params.providerName ?? ''].join(' ').toLowerCase();
  if (providersText.includes('licensed') && params.playbackKind === 'external' && !params.youtubeId) {
    return 'LICENSED';
  }
  if (
    (params.playbackKind === 'hls' || params.playbackKind === 'mp4' || params.playbackKind === 'audio') &&
    params.isPlayable !== false &&
    params.streamHealth !== 'failed' &&
    params.streamHealth !== 'retired' &&
    Boolean(params.streamUrl || params.isPlayable)
  ) {
    return 'PLAYABLE';
  }
  if (params.playbackKind === 'youtube' || (params.youtubeId && extractYouTubeId(params.youtubeId))) {
    return 'EMBEDDABLE';
  }
  if (params.isVip && params.playbackKind === 'external') {
    return 'LICENSED';
  }
  return 'DISCOVERABLE';
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + cost);
      }
    }
  }
  return dp[m][n];
}

export function fuzzyMatchScore(term: string, ...fields: (string | undefined | null)[]): number {
  const q = term.trim().toLowerCase();
  if (!q) return 1;
  const joined = fields.map((f) => (f ?? '').toLowerCase()).join(' ');
  if (!joined.trim()) return 0;

  if (joined.includes(q)) {
    return 100;
  }

  const queryTokens = q
    .split(/[^a-z0-9\u0600-\u06ff]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (queryTokens.length === 0) return 0;

  const fieldTokens = joined
    .split(/[^a-z0-9\u0600-\u06ff]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  let totalScore = 0;
  let matchedCount = 0;
  for (const qt of queryTokens) {
    if (joined.includes(qt)) {
      matchedCount += 1;
      totalScore += 40;
      continue;
    }
    if (qt.length < 4) continue;
    const maxDist = qt.length >= 7 ? 2 : 1;
    let bestTokenScore = 0;
    for (const ft of fieldTokens) {
      if (Math.abs(ft.length - qt.length) > maxDist + 1) continue;
      const dist = damerauLevenshtein(qt, ft);
      if (dist <= maxDist) {
        bestTokenScore = Math.max(bestTokenScore, dist === 1 ? 24 : 16);
      }
    }
    if (bestTokenScore > 0) {
      matchedCount += 1;
      totalScore += bestTokenScore;
    }
  }

  return matchedCount === queryTokens.length ? totalScore : 0;
}

export function matchesSearchTerm(term: string, ...fields: (string | undefined | null)[]): boolean {
  return fuzzyMatchScore(term, ...fields) > 0;
}

export function buildUnifiedSearchResults(params: {
  query: string;
  mediaItems: MediaItem[];
  creators: PublicCreator[];
  communityPages: CommunityPage[];
}): SearchResultsBundle {
  const q = params.query.trim();
  const activeMedia = params.mediaItems.filter((item) => item.isActive);
  const matchingMedia = q
    ? activeMedia.filter((item) =>
        matchesSearchTerm(
          q,
          item.title,
          item.titleAr,
          item.country,
          item.countryAr,
          item.region,
          item.category,
          item.artistOrHost,
          item.providerName,
          item.description,
          item.descriptionAr,
          item.language,
        ),
      )
    : activeMedia;

  const tvChannels = matchingMedia.filter((m) => m.category === 'tv');
  const radioStations = matchingMedia.filter((m) => m.category === 'radio');
  const movies = matchingMedia.filter((m) => m.category === 'movie');
  const series = matchingMedia.filter((m) => m.category === 'series');
  const music = matchingMedia.filter((m) => m.category === 'music');
  const youtubeChannels = matchingMedia.filter((m) => m.category === 'youtube_channel');
  const youtubeVideos = matchingMedia.filter((m) => m.category === 'youtube_video');
  const podcasts = matchingMedia.filter((m) => m.category === 'podcast');
  const sports = matchingMedia.filter((m) => m.category === 'sports');
  const liveEvents = matchingMedia.filter((m) => m.category === 'event');
  const news = matchingMedia.filter((m) => m.category === 'news');

  // Countries derived strictly from actual catalog media items matching query or country name
  const countryMap = new Map<string, { country: string; countryAr: string; region: MediaRegion; count: number }>();
  for (const item of activeMedia) {
    if (!item.country) continue;
    if (!q || matchesSearchTerm(q, item.country, item.countryAr, item.region)) {
      const key = item.country.toLowerCase();
      const existing = countryMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        countryMap.set(key, {
          country: item.country,
          countryAr: item.countryAr || item.country,
          region: item.region,
          count: 1,
        });
      }
    }
  }
  const countries = Array.from(countryMap.values()).sort((a, b) => b.count - a.count);

  // Artists / Hosts derived strictly from actual music, podcast, youtube, and radio records
  const artistMap = new Map<string, { name: string; count: number; sampleMediaId: string }>();
  for (const item of activeMedia) {
    if (!item.artistOrHost) continue;
    if (!q || matchesSearchTerm(q, item.artistOrHost, item.title, item.titleAr)) {
      const key = item.artistOrHost.toLowerCase();
      const existing = artistMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        artistMap.set(key, {
          name: item.artistOrHost,
          count: 1,
          sampleMediaId: item.id,
        });
      }
    }
  }
  const artists = Array.from(artistMap.values()).sort((a, b) => b.count - a.count);

  const creators = params.creators.filter((c) =>
    !q ? true : matchesSearchTerm(q, c.displayName, c.username, c.country, c.bio),
  );

  const communityPages = params.communityPages.filter(
    (p) =>
      p.isActive &&
      (!q ? true : matchesSearchTerm(q, p.name, p.nameAr, p.category, p.country, p.description, p.descriptionAr)),
  );

  const totalCount =
    tvChannels.length +
    radioStations.length +
    countries.length +
    movies.length +
    series.length +
    music.length +
    artists.length +
    youtubeChannels.length +
    youtubeVideos.length +
    podcasts.length +
    sports.length +
    liveEvents.length +
    news.length +
    creators.length +
    communityPages.length;

  return {
    query: q,
    totalCount,
    tvChannels,
    radioStations,
    countries,
    movies,
    series,
    music,
    artists,
    youtubeChannels,
    youtubeVideos,
    podcasts,
    sports,
    liveEvents,
    news,
    creators,
    communityPages,
  };
}
