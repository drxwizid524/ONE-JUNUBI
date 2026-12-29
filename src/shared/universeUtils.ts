import { derivePermissionStatus, extractYouTubeId, isSafeHttpUrl } from './searchAndMedia.ts';
import type {
  ContentFormat,
  MediaCategory,
  MediaClassificationType,
  MediaItem,
  MediaRegion,
  PlaybackKind,
  UniverseDomain,
  UniverseItem,
} from './types.ts';

export function normalizeDedupeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/https?:\/\//g, '')
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .trim()
    .slice(0, 140);
}

export function computeUniverseDedupeKey(domain: UniverseDomain, title: string, sourceUrl: string): string {
  const cleanTitle = normalizeDedupeText(title);
  let hostAndPath = '';
  try {
    const parsed = new URL(sourceUrl);
    hostAndPath = `${parsed.hostname.replace(/^www\./, '').toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    hostAndPath = normalizeDedupeText(sourceUrl);
  }
  return `${domain}::${cleanTitle}::${hostAndPath.slice(0, 120)}`;
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec) || 32))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ParsedFeedEntry {
  title: string;
  link: string;
  summary: string;
  publishedAt: string;
  author: string;
  youtubeId: string;
  thumbnailUrl: string;
}

export function parseRssOrAtomXml(xml: string, maxItems = 25): ParsedFeedEntry[] {
  if (!xml || typeof xml !== 'string') return [];
  const entries: ParsedFeedEntry[] = [];

  const extractTag = (block: string, tag: string): string => {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
    const match = block.match(re);
    return match ? decodeHtmlEntities(match[1]) : '';
  };

  const extractAttr = (block: string, tag: string, attr: string): string => {
    const re = new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']+)["'][^>]*>`, 'i');
    const match = block.match(re);
    return match ? match[1].trim() : '';
  };

  const rssItems = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
  const atomEntries = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
  const rawBlocks = rssItems.length > 0 ? rssItems : atomEntries;

  for (const block of rawBlocks.slice(0, maxItems)) {
    const title = extractTag(block, 'title');
    let link = extractTag(block, 'link');
    if (!link) {
      link = extractAttr(block, 'link', 'href');
    }
    const ytIdTag = extractTag(block, 'yt:videoId');
    const youtubeId = ytIdTag || extractYouTubeId(link);
    const summaryRaw =
      extractTag(block, 'description') ||
      extractTag(block, 'media:description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content');
    const publishedAt =
      extractTag(block, 'pubDate') ||
      extractTag(block, 'published') ||
      extractTag(block, 'updated') ||
      new Date().toISOString();
    const author =
      extractTag(block, 'author') ||
      extractTag(block, 'dc:creator') ||
      extractTag(block, 'name');
    const thumb =
      extractAttr(block, 'media:thumbnail', 'url') ||
      extractAttr(block, 'media:content', 'url') ||
      extractAttr(block, 'enclosure', 'url');

    if (!title || (!isSafeHttpUrl(link) && !youtubeId)) continue;

    entries.push({
      title: title.slice(0, 220),
      link: isSafeHttpUrl(link) ? link : `https://www.youtube.com/watch?v=${youtubeId}`,
      summary: summaryRaw.slice(0, 320),
      publishedAt,
      author: author.slice(0, 120),
      youtubeId,
      thumbnailUrl: isSafeHttpUrl(thumb) ? thumb : '',
    });
  }

  return entries;
}

export function determineUniversePlayback(params: {
  playbackUrl: string;
  youtubeId?: string;
  playbackKind?: PlaybackKind;
  streamHealth?: UniverseItem['streamHealth'];
}): { isPlayable: boolean; playbackKind: PlaybackKind; streamHealth: UniverseItem['streamHealth'] } {
  const yt = params.youtubeId ? extractYouTubeId(params.youtubeId) : extractYouTubeId(params.playbackUrl);
  const hasUrl = Boolean(params.playbackUrl && isSafeHttpUrl(params.playbackUrl));
  const kind = params.playbackKind || 'external';
  const directKind = kind === 'hls' || kind === 'audio' || kind === 'mp4';

  if (hasUrl && directKind && params.streamHealth !== 'failed' && params.streamHealth !== 'retired') {
    return {
      isPlayable: true,
      playbackKind: kind,
      streamHealth: params.streamHealth || 'untested',
    };
  }
  if (yt) {
    return {
      isPlayable: true,
      playbackKind: 'youtube',
      streamHealth: 'verified',
    };
  }
  if (!hasUrl) {
    return {
      isPlayable: false,
      playbackKind: 'external',
      streamHealth: 'external_only',
    };
  }
  if (params.streamHealth === 'failed' || params.streamHealth === 'retired') {
    return {
      isPlayable: false,
      playbackKind: 'external',
      streamHealth: params.streamHealth,
    };
  }
  return {
    isPlayable: false,
    playbackKind: 'external',
    streamHealth: 'external_only',
  };
}

export function mapUniverseDomainToMediaCategory(domain: UniverseDomain): MediaCategory {
  switch (domain) {
    case 'tv':
      return 'tv';
    case 'radio':
      return 'radio';
    case 'movie':
      return 'movie';
    case 'series':
      return 'series';
    case 'music':
      return 'music';
    case 'podcast':
      return 'podcast';
    case 'video':
      return 'youtube_video';
    case 'football':
    case 'sports':
      return 'sports';
    case 'news':
      return 'news';
    case 'event':
      return 'event';
    case 'tech':
    case 'business':
    case 'company':
    case 'creator':
    default:
      return 'news';
  }
}

export function universeItemToMediaItem(item: UniverseItem): MediaItem {
  const permissionStatus =
    item.permissionStatus ||
    derivePermissionStatus({
      playbackKind: item.isPlayable ? item.playbackKind : 'external',
      isPlayable: item.isPlayable,
      streamHealth: item.streamHealth,
      streamUrl: item.playbackUrl,
      youtubeId: item.youtubeId,
      watchProviders: item.watchProviders,
      providerName: item.sourceProvider,
    });
  return {
    id: item.id,
    title: item.title,
    titleAr: item.titleAr || item.title,
    category: mapUniverseDomainToMediaCategory(item.domain),
    region: item.region,
    country: item.country,
    countryAr: item.countryAr || item.country,
    language: item.language,
    artistOrHost: item.creatorOrPublisher,
    description: item.summary,
    descriptionAr: item.summaryAr || item.summary,
    streamUrl: item.isPlayable ? item.playbackUrl : '',
    fallbackUrl: item.sourceUrl || item.playbackUrl,
    youtubeId: item.youtubeId,
    playbackKind: item.isPlayable ? item.playbackKind : 'external',
    providerName: item.sourceProvider,
    isLive: item.isLive,
    isVip: false,
    isFeatured: item.isFeatured,
    isActive: item.isActive,
    viewsCount: item.metricValue ?? 0,
    createdAt: item.createdAt,
    permissionStatus,
    lastCheckedAt: item.lastCheckedAt ?? item.updatedAt,
    alternativeStreamUrl: item.alternativeStreamUrl || '',
    subtitlesUrl: item.subtitlesUrl || '',
    isDownloadable: Boolean(item.isDownloadable),
    contentFormat: item.contentFormat,
  };
}

const REGION_DISPLAY_NAMES =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;

const COUNTRY_NAME_ALIASES: Record<string, string> = {
  AE: 'United Arab Emirates',
  GB: 'United Kingdom',
  UK: 'United Kingdom',
  US: 'United States',
  CD: 'DR Congo',
  KR: 'South Korea',
  TW: 'Taiwan',
  PS: 'Palestine',
  RU: 'Russia',
  IR: 'Iran',
  VE: 'Venezuela',
  TZ: 'Tanzania',
  CI: 'Ivory Coast',
  XK: 'Kosovo',
  'the united arab emirates': 'United Arab Emirates',
  'united arab emirates': 'United Arab Emirates',
  uae: 'United Arab Emirates',
  'the united kingdom of great britain and northern ireland': 'United Kingdom',
  'united kingdom of great britain and northern ireland': 'United Kingdom',
  'the united states of america': 'United States',
  'united states of america': 'United States',
  'the sudan': 'Sudan',
  'the russian federation': 'Russia',
  'russian federation': 'Russia',
  'islamic republic of iran': 'Iran',
  'united republic of tanzania': 'Tanzania',
  'tanzania, united republic of': 'Tanzania',
  'the republic of korea': 'South Korea',
  'republic of korea': 'South Korea',
  'the democratic republic of the congo': 'DR Congo',
  'democratic republic of the congo': 'DR Congo',
  'the netherlands': 'Netherlands',
  'the philippines': 'Philippines',
  "cote d'ivoire": 'Ivory Coast',
  'coted ivoire': 'Ivory Coast',
  'syrian arab republic': 'Syria',
  'bolivarian republic of venezuela': 'Venezuela',
  'türkiye': 'Turkey',
};

export function normalizeCountryName(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'International';
  const aliasDirect = COUNTRY_NAME_ALIASES[trimmed] || COUNTRY_NAME_ALIASES[trimmed.toLowerCase()];
  if (aliasDirect) return aliasDirect;

  if (/^[A-Z]{2}$/.test(trimmed) && REGION_DISPLAY_NAMES) {
    try {
      const resolved = REGION_DISPLAY_NAMES.of(trimmed);
      if (resolved && resolved !== trimmed) {
        return COUNTRY_NAME_ALIASES[resolved.toLowerCase()] || resolved;
      }
    } catch {
      // ignore invalid ISO code
    }
  }
  return trimmed;
}

export function inferRegionFromCountry(country: string): MediaRegion {
  const normalized = normalizeCountryName(country);
  const c = normalized.toLowerCase();
  if (c.includes('south sudan') || c.includes('juba') || c.includes('junubi')) return 'south_sudan';
  if (
    c.includes('egypt') ||
    c.includes('qatar') ||
    c.includes('saudi') ||
    c.includes('uae') ||
    c.includes('emirates') ||
    c.includes('morocco') ||
    c.includes('tunisia') ||
    c.includes('algeria') ||
    c.includes('jordan') ||
    c.includes('lebanon') ||
    c.includes('sudan') ||
    c.includes('iraq') ||
    c.includes('kuwait') ||
    c.includes('bahrain') ||
    c.includes('oman') ||
    c.includes('yemen') ||
    c.includes('syria') ||
    c.includes('libya') ||
    c.includes('palestine') ||
    c.includes('mauritania') ||
    c.includes('comoros') ||
    c.includes('arab')
  ) {
    return 'arabic';
  }
  if (
    c.includes('uganda') ||
    c.includes('kenya') ||
    c.includes('nigeria') ||
    c.includes('ghana') ||
    c.includes('tanzania') ||
    c.includes('congo') ||
    c.includes('south africa') ||
    c.includes('ethiopia') ||
    c.includes('rwanda') ||
    c.includes('burundi') ||
    c.includes('senegal') ||
    c.includes('cameroon') ||
    c.includes('ivory coast') ||
    c.includes('mali') ||
    c.includes('zambia') ||
    c.includes('zimbabwe') ||
    c.includes('botswana') ||
    c.includes('namibia') ||
    c.includes('mozambique') ||
    c.includes('angola') ||
    c.includes('somalia') ||
    c.includes('eritrea') ||
    c.includes('djibouti') ||
    c.includes('malawi') ||
    c.includes('gabon') ||
    c.includes('benin') ||
    c.includes('togo') ||
    c.includes('niger') ||
    c.includes('chad') ||
    c.includes('burkina') ||
    c.includes('madagascar') ||
    c.includes('africa')
  ) {
    return 'africa';
  }
  if (
    c.includes('united kingdom') ||
    c.includes('uk') ||
    c.includes('england') ||
    c.includes('scotland') ||
    c.includes('france') ||
    c.includes('germany') ||
    c.includes('spain') ||
    c.includes('italy') ||
    c.includes('netherlands') ||
    c.includes('portugal') ||
    c.includes('belgium') ||
    c.includes('switzerland') ||
    c.includes('austria') ||
    c.includes('sweden') ||
    c.includes('norway') ||
    c.includes('denmark') ||
    c.includes('finland') ||
    c.includes('poland') ||
    c.includes('ukraine') ||
    c.includes('russia') ||
    c.includes('greece') ||
    c.includes('hungary') ||
    c.includes('czech') ||
    c.includes('romania') ||
    c.includes('bulgaria') ||
    c.includes('ireland') ||
    c.includes('turkey') ||
    c.includes('kosovo') ||
    c.includes('serbia') ||
    c.includes('croatia') ||
    c.includes('moldova') ||
    c.includes('georgia') ||
    c.includes('europe')
  ) {
    return 'europe';
  }
  if (
    c.includes('india') ||
    c.includes('china') ||
    c.includes('japan') ||
    c.includes('korea') ||
    c.includes('indonesia') ||
    c.includes('pakistan') ||
    c.includes('thailand') ||
    c.includes('vietnam') ||
    c.includes('malaysia') ||
    c.includes('philippines') ||
    c.includes('bangladesh') ||
    c.includes('singapore') ||
    c.includes('taiwan') ||
    c.includes('iran') ||
    c.includes('afghanistan') ||
    c.includes('kazakhstan') ||
    c.includes('azerbaijan') ||
    c.includes('asia')
  ) {
    return 'asia';
  }
  if (
    c.includes('united states') ||
    c.includes('usa') ||
    c.includes('canada') ||
    c.includes('mexico') ||
    c.includes('dominican') ||
    c.includes('cuba') ||
    c.includes('costa rica') ||
    c.includes('jamaica') ||
    c.includes('north america')
  ) {
    return 'north_america';
  }
  if (
    c.includes('brazil') ||
    c.includes('argentina') ||
    c.includes('colombia') ||
    c.includes('chile') ||
    c.includes('peru') ||
    c.includes('venezuela') ||
    c.includes('uruguay') ||
    c.includes('ecuador') ||
    c.includes('bolivia') ||
    c.includes('paraguay') ||
    c.includes('south america')
  ) {
    return 'south_america';
  }
  if (c.includes('australia') || c.includes('new zealand') || c.includes('vanuatu') || c.includes('fiji') || c.includes('oceania')) {
    return 'oceania';
  }
  return 'international';
}

export function extractReleaseYear(title: string, publishedAt?: string): number | null {
  const titleMatch = title.match(/\((\d{4})\)/);
  if (titleMatch) {
    const y = Number(titleMatch[1]);
    if (y >= 1900 && y <= 2030) return y;
  }
  if (publishedAt && /^\d{4}/.test(publishedAt)) {
    const y = Number(publishedAt.slice(0, 4));
    if (y >= 1900 && y <= 2030) return y;
  }
  return null;
}

export function normalizeGenreTags(subCategory: string, domain: UniverseDomain): string[] {
  const raw = (subCategory || '').toLowerCase();
  const tags: string[] = [];
  if (raw.includes('action') || raw.includes('ação') || raw.includes('アクション') || raw.includes('액션')) tags.push('Action & Adventure');
  if (raw.includes('comedy') || raw.includes('comédie') || raw.includes('コメディ') || raw.includes('코미디')) tags.push('Comedy');
  if (raw.includes('drama') || raw.includes('drame') || raw.includes('ドラマ') || raw.includes('드라마')) tags.push('Drama');
  if (raw.includes('horror') || raw.includes('terror') || raw.includes('ホラー') || raw.includes('호러')) tags.push('Horror');
  if (raw.includes('thriller') || raw.includes('suspense') || raw.includes('スリラー')) tags.push('Thriller');
  if (raw.includes('sci-fi') || raw.includes('sf') || raw.includes('ficção') || raw.includes('fantasy')) tags.push('Sci-Fi & Fantasy');
  if (raw.includes('kids') || raw.includes('infantil') || raw.includes('cartoon') || raw.includes('animation') || raw.includes('키즈') || raw.includes('family')) tags.push('Kids & Family');
  if (raw.includes('documentary')) tags.push('Documentary');
  if (raw.includes('classic') || raw.includes('public domain')) tags.push('Classic Cinema');
  if (raw.includes('western') || raw.includes('faroeste')) tags.push('Western');
  if (raw.includes('romance')) tags.push('Romance');
  if (raw.includes('new release')) tags.push('New Releases');
  if (raw.includes('regional')) tags.push('Regional Cinema');
  if (tags.length === 0) {
    if (domain === 'tv') tags.push('Live TV');
    else if (domain === 'radio') tags.push('Live Radio');
    else if (domain === 'movie') tags.push('Cinema');
    else if (domain === 'series') tags.push('Series');
    else if (domain === 'music') tags.push('Music');
    else if (domain === 'podcast') tags.push('Podcast');
    else if (domain === 'football' || domain === 'sports') tags.push('Sports');
    else if (domain === 'event') tags.push('Live Event');
    else tags.push(subCategory || 'General');
  }
  return Array.from(new Set(tags));
}

export function classifyUniverseItem(params: {
  domain: UniverseDomain;
  externalId?: string;
  subCategory?: string;
  sourceProvider?: string;
  playbackKind?: PlaybackKind;
  playbackUrl?: string;
  title?: string;
  publishedAt?: string;
  isLive?: boolean;
}): {
  mediaType: MediaClassificationType;
  contentFormat: ContentFormat;
  genres: string[];
  releaseYear: number | null;
  ageRating: string;
  isKids: boolean;
} {
  const domain = params.domain;
  const sub = (params.subCategory || '').toLowerCase();
  const provider = (params.sourceProvider || '').toLowerCase();
  const playbackUrl = (params.playbackUrl || '').toLowerCase();
  const extId = (params.externalId || '').toLowerCase();
  const title = params.title || '';
  const isKids =
    sub.includes('kids') ||
    sub.includes('animation') ||
    sub.includes('cartoon') ||
    sub.includes('family') ||
    title.toLowerCase().includes('pbs kids') ||
    title.toLowerCase().includes('spacetoon') ||
    title.toLowerCase().includes('mbc3') ||
    title.toLowerCase().includes('cocomelon');

  let mediaType: MediaClassificationType = 'YOUTUBE_VIDEO';
  let contentFormat: ContentFormat = 'directory_only';

  if (domain === 'tv') {
    mediaType = isKids ? 'KIDS_CONTENT' : 'TV_CHANNEL';
    contentFormat = params.playbackKind === 'external' ? 'directory_only' : 'live_stream';
  } else if (domain === 'radio') {
    mediaType = 'RADIO';
    contentFormat = params.playbackKind === 'external' ? 'directory_only' : 'live_stream';
  } else if (domain === 'movie') {
    mediaType = 'MOVIE';
    const titleLower = title.toLowerCase();
    const isTrailer =
      extId.startsWith('itunes-mv-') ||
      provider.includes('itunes') ||
      provider.includes('apple tv') ||
      playbackUrl.endsWith('.m4v') ||
      sub.includes('trailer') ||
      /\btrailer\b|\bteaser\b|\bpreview\b/i.test(titleLower);
    if (isTrailer) {
      contentFormat = 'trailer';
    } else if (
      params.playbackKind === 'mp4' ||
      params.playbackKind === 'hls' ||
      provider.includes('internet archive') ||
      provider.includes('blender') ||
      playbackUrl.endsWith('.mp4')
    ) {
      contentFormat = 'full_feature';
    } else if (params.playbackKind === 'youtube') {
      contentFormat = 'full_feature';
    } else {
      contentFormat = 'directory_only';
    }
  } else if (domain === 'series') {
    mediaType = 'SERIES';
    contentFormat = params.playbackKind === 'external' ? 'directory_only' : 'full_feature';
  } else if (domain === 'music') {
    mediaType = params.playbackKind === 'youtube' ? 'MUSIC_VIDEO' : 'MUSIC';
    contentFormat = params.isLive ? 'live_stream' : params.playbackKind === 'external' ? 'directory_only' : 'clip';
  } else if (domain === 'podcast') {
    mediaType = 'PODCAST';
    contentFormat = params.playbackKind === 'external' ? 'directory_only' : 'clip';
  } else if (domain === 'football' || domain === 'sports') {
    mediaType = params.playbackKind === 'hls' || params.playbackKind === 'youtube' ? 'SPORTS_VIDEO' : 'SPORTS_EVENT';
    contentFormat = params.isLive && params.playbackKind === 'hls' ? 'live_stream' : params.playbackKind === 'external' ? 'directory_only' : 'clip';
  } else if (domain === 'event') {
    mediaType = 'LIVE_EVENT';
    contentFormat = params.isLive && params.playbackKind !== 'external' ? 'live_stream' : 'directory_only';
  } else if (domain === 'video') {
    mediaType = isKids ? 'KIDS_CONTENT' : 'YOUTUBE_VIDEO';
    contentFormat = params.playbackKind === 'external' ? 'directory_only' : 'clip';
  } else if (domain === 'tech' || domain === 'news' || domain === 'business') {
    mediaType = sub.includes('documentar') ? 'DOCUMENTARY' : 'YOUTUBE_VIDEO';
    contentFormat = params.playbackKind === 'external' ? 'directory_only' : 'clip';
  }

  const genres = normalizeGenreTags(params.subCategory || '', domain);
  const releaseYear = extractReleaseYear(title, params.publishedAt);
  const ageRating = isKids ? 'All Ages / Family' : domain === 'movie' || domain === 'series' ? 'General / Unrated Catalogue' : 'All Audiences';

  return {
    mediaType,
    contentFormat,
    genres,
    releaseYear,
    ageRating,
    isKids,
  };
}

