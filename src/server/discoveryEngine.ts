import crypto from 'node:crypto';
import net from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { derivePermissionStatus, fuzzyMatchScore, isSafeHttpUrl } from '../shared/searchAndMedia.ts';
import { deriveAuditStatus } from '../shared/mediaAudit.ts';
import type {
  CategoryStatRow,
  CompanySocialCategory,
  CountryDirectoryEntry,
  FaultLayer,
  MediaAuditStatus,
  MediaRegion,
  PaginatedUniverseResponse,
  ProviderRegistryRecord,
  SeriesEpisode,
  SportsFixture,
  SportsStanding,
  SyncLogEntry,
  UniverseDomain,
  UniverseItem,
  UniverseStatsSummary,
} from '../shared/types.ts';
import {
  classifyUniverseItem,
  computeUniverseDedupeKey,
  determineUniversePlayback,
  inferRegionFromCountry,
  normalizeCountryName,
  parseRssOrAtomXml,
} from '../shared/universeUtils.ts';
import { getResolvedProviderKey, maskSecretValue } from './secrets.ts';

const FACET_CACHE_TTL_MS = 60_000;
const STATS_CACHE_TTL_MS = 30_000;
const facetCache = new Map<string, { expiresAt: number; countries: string[]; languages: string[]; providers: string[] }>();
let statsCache: { expiresAt: number; value: UniverseStatsSummary } | null = null;

export function invalidateUniverseCache(): void {
  facetCache.clear();
  statsCache = null;
}

function isBlockedHost(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean || clean === 'localhost' || clean === '::1' || clean.endsWith('.local') || clean.endsWith('.internal')) {
    return true;
  }
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  return false;
}

export async function safeFetchText(
  rawUrl: string,
  options: { timeoutMs?: number; headers?: Record<string, string>; retries?: number; maxBytes?: number } = {},
): Promise<string> {
  if (!isSafeHttpUrl(rawUrl)) {
    throw new Error('Blocked unsafe URL scheme');
  }
  const parsed = new URL(rawUrl);
  if (isBlockedHost(parsed.hostname)) {
    throw new Error('Blocked private or loopback host');
  }

  const timeoutMs = options.timeoutMs ?? 6500;
  const maxRetries = options.retries ?? 1;
  const maxBytes = options.maxBytes ?? 2_000_000;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(rawUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 ONE-JUNUBI/1.0',
          Accept: 'application/json, application/xml, text/xml, application/rss+xml, */*;q=0.8',
          ...(options.headers || {}),
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength > maxBytes) {
        return Buffer.from(buf.slice(0, maxBytes)).toString('utf8');
      }
      return Buffer.from(buf).toString('utf8');
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('External request failed');
}

export async function safeFetchJson<T>(
  rawUrl: string,
  options: { timeoutMs?: number; headers?: Record<string, string>; retries?: number; maxBytes?: number } = {},
): Promise<T> {
  const txt = await safeFetchText(rawUrl, options);
  return JSON.parse(txt) as T;
}

export type UpsertUniverseCandidate = Partial<
  Omit<UniverseItem, 'id' | 'dedupHash' | 'createdAt' | 'updatedAt'>
> &
  Pick<UniverseItem, 'domain' | 'title' | 'sourceProvider' | 'sourceUrl'>;

export function upsertUniverseBatch(
  db: DatabaseSync,
  items: UpsertUniverseCandidate[],
): { inserted: number; updated: number; deduped: number } {
  const now = new Date().toISOString();
  let inserted = 0;
  let updated = 0;
  let deduped = 0;

  const findExisting = db.prepare('SELECT id FROM universe_items WHERE dedup_hash = ?');
  const insertStmt = db.prepare(`
    INSERT INTO universe_items (
      id, external_id, dedup_hash, domain, media_type, content_format, genres_json,
      release_year, age_rating, cast_or_director, sub_category, title, title_ar, summary, summary_ar,
      region, country, country_ar, language, creator_or_publisher, source_provider,
      source_url, playback_url, youtube_id, playback_kind, is_playable, is_live,
      stream_health, last_checked_at, thumbnail_url, published_at, event_date,
      location_text, watch_providers_json, metric_label, metric_value,
      is_trending, is_featured, is_approved, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateStmt = db.prepare(`
    UPDATE universe_items
    SET sub_category = COALESCE(NULLIF(?, ''), sub_category),
        media_type = COALESCE(NULLIF(?, ''), media_type),
        content_format = COALESCE(NULLIF(?, ''), content_format),
        genres_json = CASE WHEN ? != '[]' THEN ? ELSE genres_json END,
        release_year = COALESCE(?, release_year),
        age_rating = COALESCE(NULLIF(?, ''), age_rating),
        summary = COALESCE(NULLIF(?, ''), summary),
        region = COALESCE(NULLIF(?, ''), region),
        country = COALESCE(NULLIF(?, ''), country),
        country_ar = COALESCE(NULLIF(?, ''), country_ar),
        playback_url = COALESCE(NULLIF(?, ''), playback_url),
        youtube_id = COALESCE(NULLIF(?, ''), youtube_id),
        playback_kind = CASE WHEN ? != 'external' THEN ? ELSE playback_kind END,
        is_playable = MAX(is_playable, ?),
        thumbnail_url = COALESCE(NULLIF(?, ''), thumbnail_url),
        metric_value = COALESCE(?, metric_value),
        is_trending = MAX(is_trending, ?),
        updated_at = ?
    WHERE id = ?
  `);

  const seenHashes = new Set<string>();
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const item of items) {
      const safePlaybackUrl = item.playbackUrl || '';
      if (!item.title || !isSafeHttpUrl(item.sourceUrl || safePlaybackUrl)) continue;
      const hash = computeUniverseDedupeKey(item.domain, item.title, item.sourceUrl || safePlaybackUrl);
      if (seenHashes.has(hash)) {
        deduped++;
        continue;
      }
      seenHashes.add(hash);

      const playback = determineUniversePlayback({
        playbackUrl: safePlaybackUrl,
        youtubeId: item.youtubeId,
        playbackKind: item.playbackKind,
        streamHealth: item.streamHealth,
      });

      const subCategory = item.subCategory || '';
      const summary = item.summary || '';
      const region = item.region || 'international';
      const country = item.country || 'International';
      const countryAr = item.countryAr || country;

      const cls = classifyUniverseItem({
        domain: item.domain,
        externalId: item.externalId,
        subCategory,
        sourceProvider: item.sourceProvider,
        playbackKind: playback.playbackKind,
        playbackUrl: safePlaybackUrl,
        title: item.title,
        publishedAt: item.publishedAt,
        isLive: item.isLive,
      });
      const resolvedMediaType = item.mediaType || cls.mediaType;
      const resolvedFormat = item.contentFormat || cls.contentFormat;
      const resolvedGenresJson = JSON.stringify(item.genres?.length ? item.genres : cls.genres);
      const resolvedYear = item.releaseYear ?? cls.releaseYear;
      const resolvedAge = item.ageRating || cls.ageRating;

      const safeThumb = item.thumbnailUrl && isSafeHttpUrl(item.thumbnailUrl) ? item.thumbnailUrl : '';

      const existing = findExisting.get(hash) as { id: string } | undefined;
      if (existing) {
        updateStmt.run(
          subCategory,
          resolvedMediaType,
          resolvedFormat,
          resolvedGenresJson,
          resolvedGenresJson,
          resolvedYear,
          resolvedAge,
          summary,
          region,
          country,
          countryAr,
          playback.isPlayable ? safePlaybackUrl : '',
          item.youtubeId || '',
          playback.playbackKind,
          playback.playbackKind,
          playback.isPlayable ? 1 : 0,
          safeThumb,
          item.metricValue ?? null,
          item.isTrending ? 1 : 0,
          now,
          existing.id,
        );
        updated++;
      } else {
        const id = `uni-${crypto.createHash('sha1').update(hash).digest('hex').slice(0, 16)}`;
        insertStmt.run(
          id,
          item.externalId || id,
          hash,
          item.domain,
          resolvedMediaType,
          resolvedFormat,
          resolvedGenresJson,
          resolvedYear,
          resolvedAge,
          item.castOrDirector || '',
          subCategory,
          item.title.slice(0, 220),
          item.titleAr || item.title.slice(0, 220),
          summary.slice(0, 420),
          item.summaryAr || summary.slice(0, 420),
          region,
          country,
          countryAr,
          item.language || 'English',
          item.creatorOrPublisher || item.sourceProvider,
          item.sourceProvider,
          item.sourceUrl,
          playback.isPlayable ? safePlaybackUrl : '',
          item.youtubeId || '',
          playback.playbackKind,
          playback.isPlayable ? 1 : 0,
          item.isLive ? 1 : 0,
          playback.streamHealth,
          now,
          safeThumb,
          item.publishedAt || now,
          item.eventDate || '',
          item.locationText || '',
          JSON.stringify(item.watchProviders || []),
          item.metricLabel || '',
          item.metricValue ?? null,
          item.isTrending ? 1 : 0,
          item.isFeatured ? 1 : 0,
          item.isApproved === false ? 0 : 1,
          item.isActive === false ? 0 : 1,
          now,
          now,
        );
        inserted++;
      }
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return { inserted, updated, deduped };
}

function upsertSportsFixtures(db: DatabaseSync, fixtures: SportsFixture[]): number {
  let count = 0;
  const stmt = db.prepare(`
    INSERT INTO sports_fixtures (
      id, external_id, sport, league_slug, league_name, region, country,
      home_team, away_team, home_score, away_score, status, status_detail,
      kickoff_at, venue, broadcaster_name, broadcaster_url, is_stream_available,
      source_provider, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(external_id) DO UPDATE SET
      sport = excluded.sport,
      league_name = excluded.league_name,
      home_score = excluded.home_score,
      away_score = excluded.away_score,
      status = excluded.status,
      status_detail = excluded.status_detail,
      broadcaster_name = excluded.broadcaster_name,
      broadcaster_url = excluded.broadcaster_url,
      is_stream_available = excluded.is_stream_available,
      updated_at = excluded.updated_at
  `);
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const f of fixtures) {
      stmt.run(
        f.id,
        f.externalId,
        f.sport,
        f.leagueSlug,
        f.leagueName,
        f.region,
        f.country,
        f.homeTeam,
        f.awayTeam,
        f.homeScore,
        f.awayScore,
        f.status,
        f.statusDetail,
        f.kickoffAt,
        f.venue,
        f.broadcasterName,
        f.broadcasterUrl,
        f.isStreamAvailable ? 1 : 0,
        f.sourceProvider,
        f.updatedAt,
      );
      count++;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  return count;
}

function upsertSportsStandings(db: DatabaseSync, standings: SportsStanding[]): number {
  if (standings.length === 0) return 0;
  let count = 0;
  const stmt = db.prepare(`
    INSERT INTO sports_standings (
      id, league_slug, league_name, region, country, rank, team_name, team_logo,
      played, won, drawn, lost, goals_for, goals_against, goal_diff, points, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      rank = excluded.rank,
      team_logo = excluded.team_logo,
      played = excluded.played,
      won = excluded.won,
      drawn = excluded.drawn,
      lost = excluded.lost,
      goals_for = excluded.goals_for,
      goals_against = excluded.goals_against,
      goal_diff = excluded.goal_diff,
      points = excluded.points,
      updated_at = excluded.updated_at
  `);
  const leagueSlugs = Array.from(new Set(standings.map((s) => s.leagueSlug)));
  const clearLeague = db.prepare('DELETE FROM sports_standings WHERE league_slug = ?');

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const slug of leagueSlugs) {
      clearLeague.run(slug);
    }
    for (const s of standings) {
      stmt.run(
        s.id,
        s.leagueSlug,
        s.leagueName,
        s.region,
        s.country,
        s.rank,
        s.teamName,
        s.teamLogo,
        s.played,
        s.won,
        s.drawn,
        s.lost,
        s.goalsFor,
        s.goalsAgainst,
        s.goalDiff,
        s.points,
        s.updatedAt,
      );
      count++;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  return count;
}

// --- INDEPENDENT PROVIDER ADAPTERS ---

async function syncRadioBrowser(): Promise<UpsertUniverseCandidate[]> {
  interface RbStation {
    stationuuid: string;
    name: string;
    url_resolved: string;
    url: string;
    homepage: string;
    favicon: string;
    tags: string;
    country: string;
    countrycode?: string;
    language: string;
    votes: number;
    clickcount: number;
    codec: string;
  }

  const countryQueries: { code: string; limit: number }[] = [
    // South Sudan & Immediate Neighbours
    { code: 'SS', limit: 50 },
    { code: 'SD', limit: 25 },
    { code: 'UG', limit: 25 },
    { code: 'KE', limit: 25 },
    { code: 'ET', limit: 25 },
    { code: 'CD', limit: 20 },
    // East, West, Central & Southern Africa
    { code: 'TZ', limit: 25 },
    { code: 'NG', limit: 25 },
    { code: 'GH', limit: 20 },
    { code: 'ZA', limit: 25 },
    { code: 'RW', limit: 15 },
    { code: 'BI', limit: 15 },
    { code: 'SN', limit: 15 },
    { code: 'CM', limit: 15 },
    { code: 'CI', limit: 12 },
    { code: 'ML', limit: 12 },
    { code: 'ZM', limit: 12 },
    { code: 'ZW', limit: 12 },
    { code: 'BW', limit: 10 },
    { code: 'NA', limit: 10 },
    { code: 'MZ', limit: 10 },
    { code: 'AO', limit: 10 },
    // Arabic MENA World
    { code: 'EG', limit: 25 },
    { code: 'SA', limit: 20 },
    { code: 'AE', limit: 20 },
    { code: 'QA', limit: 15 },
    { code: 'KW', limit: 12 },
    { code: 'BH', limit: 10 },
    { code: 'OM', limit: 10 },
    { code: 'JO', limit: 15 },
    { code: 'LB', limit: 18 },
    { code: 'IQ', limit: 15 },
    { code: 'YE', limit: 10 },
    { code: 'MA', limit: 20 },
    { code: 'DZ', limit: 20 },
    { code: 'TN', limit: 20 },
    { code: 'LY', limit: 10 },
    // Europe
    { code: 'GB', limit: 25 },
    { code: 'FR', limit: 20 },
    { code: 'DE', limit: 20 },
    { code: 'ES', limit: 15 },
    { code: 'IT', limit: 15 },
    { code: 'NL', limit: 15 },
    { code: 'PT', limit: 12 },
    { code: 'BE', limit: 10 },
    { code: 'SE', limit: 10 },
    { code: 'CH', limit: 10 },
    { code: 'PL', limit: 12 },
    { code: 'TR', limit: 15 },
    // Americas
    { code: 'US', limit: 25 },
    { code: 'CA', limit: 15 },
    { code: 'MX', limit: 15 },
    { code: 'BR', limit: 20 },
    { code: 'AR', limit: 15 },
    { code: 'CO', limit: 12 },
    { code: 'CL', limit: 12 },
    // Asia & Oceania
    { code: 'IN', limit: 20 },
    { code: 'JP', limit: 15 },
    { code: 'KR', limit: 15 },
    { code: 'ID', limit: 12 },
    { code: 'PK', limit: 12 },
    { code: 'CN', limit: 12 },
    { code: 'MY', limit: 10 },
    { code: 'PH', limit: 12 },
    { code: 'AU', limit: 18 },
    { code: 'NZ', limit: 10 },
  ];

  const endpoints = [
    'https://de1.api.radio-browser.info/json/stations/topvote/40?hidebroken=true',
    ...countryQueries.map(
      (c) => `https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/${c.code}?limit=${c.limit}&order=votes&reverse=true&hidebroken=true`,
    ),
  ];

  const settled: PromiseSettledResult<RbStation[]>[] = [];
  for (let i = 0; i < endpoints.length; i += 10) {
    const batch = endpoints.slice(i, i + 10);
    const res = await Promise.allSettled(
      batch.map((u) => safeFetchJson<RbStation[]>(u, { timeoutMs: 6500, retries: 0 })),
    );
    settled.push(...res);
  }

  const now = new Date().toISOString();
  const out: UpsertUniverseCandidate[] = [];

  for (const res of settled) {
    if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
    for (const s of res.value) {
      const stream = s.url_resolved || s.url;
      if (!s.name || !isSafeHttpUrl(stream)) continue;
      const country = normalizeCountryName(s.country || s.countrycode || 'International');
      const tagsLower = (s.tags || '').toLowerCase();
      let sub = 'Worldwide Radio';
      if (tagsLower.includes('sport')) sub = 'Sports Radio';
      else if (tagsLower.includes('news') || tagsLower.includes('talk')) sub = 'News Radio';
      else if (tagsLower.includes('music') || tagsLower.includes('pop') || tagsLower.includes('afrobeat')) sub = 'Music Radio';
      else if (tagsLower.includes('edu')) sub = 'Educational Radio';
      else if (tagsLower.includes('cultur')) sub = 'Cultural Radio';

      out.push({
        externalId: `rb-${s.stationuuid}`,
        domain: 'radio',
        subCategory: sub,
        title: s.name.trim(),
        titleAr: s.name.trim(),
        summary: `${sub} broadcasting from ${country}${s.language ? ` (${s.language})` : ''}.`,
        summaryAr: `${sub} من ${country}${s.language ? ` (${s.language})` : ''}.`,
        region: inferRegionFromCountry(country),
        country,
        countryAr: country,
        language: s.language || 'Multilingual',
        creatorOrPublisher: s.name.trim(),
        sourceProvider: 'Radio Browser Directory',
        sourceUrl: isSafeHttpUrl(s.homepage) ? s.homepage : stream,
        playbackUrl: stream,
        youtubeId: '',
        playbackKind: 'audio',
        isPlayable: true,
        isLive: true,
        streamHealth: 'verified',
        thumbnailUrl: isSafeHttpUrl(s.favicon) ? s.favicon : '',
        publishedAt: now,
        eventDate: '',
        locationText: country,
        watchProviders: ['ONE JUNUBI Audio Player'],
        metricLabel: 'Directory Votes',
        metricValue: Number(s.votes || 0),
        isTrending: Number(s.votes || 0) > 1000 || country === 'South Sudan',
        isFeatured: false,
        isApproved: true,
        isActive: true,
      });
    }
  }

  // Verified genuine South Sudan live audio streams & official FM station portals (never fabricated)
  const verifiedSouthSudanStations: {
    id: string;
    title: string;
    titleAr: string;
    sub: string;
    lang: string;
    location: string;
    sourceUrl: string;
    playbackUrl: string;
    provider: string;
  }[] = [
    {
      id: 'ss-eye-radio',
      title: 'Eye Radio 98.6 FM Juba',
      titleAr: 'راديو آي 98.6 إف إم جوبا',
      sub: 'News Radio',
      lang: 'English / Arabic / Local',
      location: 'Juba, South Sudan',
      sourceUrl: 'https://eyeradio.org/live-stream/',
      playbackUrl: 'https://media.streambrothers.com:8000/stream',
      provider: 'Eye Radio Network',
    },
    {
      id: 'ss-hero-radio',
      title: 'Hero Radio (South Sudan)',
      titleAr: 'هيرو راديو جنوب السودان',
      sub: 'Music Radio',
      lang: 'English / Arabic',
      location: 'Juba, South Sudan',
      sourceUrl: 'https://onlineradiobox.com/ss/hero/',
      playbackUrl: 'https://a2.asurahosting.com:6790/southsudan.mp3',
      provider: 'OnlineRadioBox / AsuraHosting',
    },
    {
      id: 'ss-rmc-imprint',
      title: 'RMC Imprint Radio South Sudan',
      titleAr: 'إذاعة RMC إمبرينت جنوب السودان',
      sub: 'Cultural Radio',
      lang: 'English / Multilingual',
      location: 'Juba, South Sudan',
      sourceUrl: 'https://zeno.fm/',
      playbackUrl: 'https://stream.zeno.fm/acw68hd40uquv',
      provider: 'Zeno.fm',
    },
    {
      id: 'ss-miraya-fm',
      title: 'Radio Miraya 101.0 FM Juba (UNMISS)',
      titleAr: 'راديو مرايا 101.0 إف إم جوبا',
      sub: 'News Radio',
      lang: 'English / Arabic / Local',
      location: 'Juba, South Sudan',
      sourceUrl: 'https://www.radiomiraya.org/',
      playbackUrl: '',
      provider: 'UNMISS Radio Miraya Official',
    },
    {
      id: 'ss-radio-tamazuj',
      title: 'Radio Tamazuj Audio Broadcasts',
      titleAr: 'راديو تمازج — النشرات الصوتية',
      sub: 'News Radio',
      lang: 'Arabic / English',
      location: 'South Sudan / Border States',
      sourceUrl: 'https://www.radiotamazuj.org/',
      playbackUrl: '',
      provider: 'Radio Tamazuj Official',
    },
    {
      id: 'ss-bakhita-radio',
      title: 'Bakhita Radio 91.0 FM Juba (CRN)',
      titleAr: 'راديو بخيتة 91.0 إف إم جوبا',
      sub: 'Cultural Radio',
      lang: 'English / Juba Arabic',
      location: 'Juba, Central Equatoria',
      sourceUrl: 'https://catholicradionetwork.org/',
      playbackUrl: '',
      provider: 'Catholic Radio Network South Sudan',
    },
    {
      id: 'ss-emmanuel-torit',
      title: 'Radio Emmanuel 89.0 FM Torit (CRN)',
      titleAr: 'راديو إيمانويل 89.0 إف إم توريت',
      sub: 'Cultural Radio',
      lang: 'English / Otuho / Arabic',
      location: 'Torit, Eastern Equatoria',
      sourceUrl: 'https://catholicradionetwork.org/',
      playbackUrl: '',
      provider: 'Catholic Radio Network South Sudan',
    },
    {
      id: 'ss-voice-of-hope-wau',
      title: 'Voice of Hope 98.65 FM Wau (CRN)',
      titleAr: 'إذاعة صوت الأمل 98.65 إف إم واو',
      sub: 'Cultural Radio',
      lang: 'English / Luo / Arabic',
      location: 'Wau, Western Bahr el Ghazal',
      sourceUrl: 'https://catholicradionetwork.org/',
      playbackUrl: '',
      provider: 'Catholic Radio Network South Sudan',
    },
    {
      id: 'ss-good-news-rumbek',
      title: 'Good News Radio 89.0 FM Rumbek (CRN)',
      titleAr: 'راديو الخبر السار 89.0 إف إم رمبيك',
      sub: 'Cultural Radio',
      lang: 'English / Dinka',
      location: 'Rumbek, Lakes State',
      sourceUrl: 'https://catholicradionetwork.org/',
      playbackUrl: '',
      provider: 'Catholic Radio Network South Sudan',
    },
    {
      id: 'ss-easter-yei',
      title: 'Radio Easter 94.0 FM Yei (CRN)',
      titleAr: 'راديو إيستر 94.0 إف إم ياي',
      sub: 'Cultural Radio',
      lang: 'English / Kakwa / Arabic',
      location: 'Yei, Central Equatoria',
      sourceUrl: 'https://catholicradionetwork.org/',
      playbackUrl: '',
      provider: 'Catholic Radio Network South Sudan',
    },
    {
      id: 'ss-anisa-yambio',
      title: 'Radio Anisa 92.2 FM Yambio (CRN)',
      titleAr: 'راديو أنيسة 92.2 إف إم يامبيو',
      sub: 'Cultural Radio',
      lang: 'English / Zande / Arabic',
      location: 'Yambio, Western Equatoria',
      sourceUrl: 'https://catholicradionetwork.org/',
      playbackUrl: '',
      provider: 'Catholic Radio Network South Sudan',
    },
    {
      id: 'ss-sout-al-mahaba-malakal',
      title: 'Sout al Mahaba 89.5 FM Malakal (CRN)',
      titleAr: 'إذاعة صوت المحبة 89.5 إف إم ملكال',
      sub: 'Cultural Radio',
      lang: 'Arabic / Shilluk / Nuer / English',
      location: 'Malakal, Upper Nile',
      sourceUrl: 'https://catholicradionetwork.org/',
      playbackUrl: '',
      provider: 'Catholic Radio Network South Sudan',
    },
    {
      id: 'ss-don-bosco-tonj',
      title: 'Radio Don Bosco 93.1 FM Tonj',
      titleAr: 'راديو دون بوسكو 93.1 إف إم تونج',
      sub: 'Educational Radio',
      lang: 'English / Dinka / Arabic',
      location: 'Tonj, Warrap State',
      sourceUrl: 'https://catholicradionetwork.org/',
      playbackUrl: '',
      provider: 'Catholic Radio Network South Sudan',
    },
  ];

  for (const ss of verifiedSouthSudanStations) {
    const hasStream = Boolean(ss.playbackUrl);
    out.push({
      externalId: ss.id,
      domain: 'radio',
      subCategory: ss.sub,
      title: ss.title,
      titleAr: ss.titleAr,
      summary: `${ss.location} · ${hasStream ? 'Verified live online audio stream' : 'Official FM broadcaster directory (terrestrial FM / web portal)'}`,
      summaryAr: `${ss.location} · ${hasStream ? 'بث إذاعي مباشر عبر الإنترنت' : 'دليل الإذاعة الرسمية (بث أرضي وبوابة رسمية)'}`,
      region: 'south_sudan',
      country: 'South Sudan',
      countryAr: 'جنوب السودان',
      language: ss.lang,
      creatorOrPublisher: ss.title,
      sourceProvider: ss.provider,
      sourceUrl: ss.sourceUrl,
      playbackUrl: ss.playbackUrl,
      youtubeId: '',
      playbackKind: hasStream ? 'audio' : 'external',
      isPlayable: hasStream,
      isLive: hasStream,
      streamHealth: hasStream ? 'verified' : 'external_only',
      thumbnailUrl: '',
      publishedAt: now,
      eventDate: '',
      locationText: ss.location,
      watchProviders: [hasStream ? 'ONE JUNUBI Audio Player' : ss.provider],
      metricLabel: hasStream ? 'Live FM Stream' : 'Official FM Directory',
      metricValue: hasStream ? 100 : null,
      isTrending: hasStream,
      isFeatured: ss.id === 'ss-eye-radio',
      isApproved: true,
      isActive: true,
    });
  }

  return out;
}

async function syncIptvOrgDirectory(): Promise<UpsertUniverseCandidate[]> {
  interface IptvChannel {
    id: string;
    name: string;
    country: string;
    categories: string[];
    website?: string;
    logo?: string;
  }
  interface IptvStream {
    channel: string;
    url: string;
    quality?: string;
  }

  interface IptvLogo {
    channel: string;
    url: string;
  }

  const [channels, streams, logos] = await Promise.all([
    safeFetchJson<IptvChannel[]>('https://iptv-org.github.io/api/channels.json', { timeoutMs: 14000, maxBytes: 30_000_000 }),
    safeFetchJson<IptvStream[]>('https://iptv-org.github.io/api/streams.json', { timeoutMs: 14000, maxBytes: 30_000_000 }),
    safeFetchJson<IptvLogo[]>('https://iptv-org.github.io/api/logos.json', { timeoutMs: 14000, maxBytes: 20_000_000 }).catch(() => [] as IptvLogo[]),
  ]);

  const logoByChan = new Map<string, string>();
  for (const lg of logos) {
    if (!lg?.channel || !lg?.url || !lg.url.startsWith('https://') || !isSafeHttpUrl(lg.url)) continue;
    if (lg.url.toLowerCase().includes('imgur.com')) continue;
    if (!logoByChan.has(lg.channel)) {
      logoByChan.set(lg.channel, lg.url);
    }
  }

  const httpsStreamByChan = new Map<string, string>();
  const anyStreamByChan = new Map<string, string>();
  for (const st of streams) {
    if (!st.channel || !isSafeHttpUrl(st.url) || !st.url.includes('.m3u8')) continue;
    if (st.url.startsWith('https://') && !httpsStreamByChan.has(st.channel)) {
      httpsStreamByChan.set(st.channel, st.url);
    }
    if (!anyStreamByChan.has(st.channel)) {
      anyStreamByChan.set(st.channel, st.url);
    }
  }

  const now = new Date().toISOString();
  const out: UpsertUniverseCandidate[] = [];
  const countsByBucket = new Map<string, number>();

  const incBucket = (key: string, max: number): boolean => {
    const cur = countsByBucket.get(key) || 0;
    if (cur >= max) return false;
    countsByBucket.set(key, cur + 1);
    return true;
  };

  // Pass 1: South Sudan, Kids & Animation, Sports, and Playable HTTPS streams worldwide
  // Pass 2: Official broadcaster websites for African / Arab countries lacking HTTPS streams
  for (const pass of ['playable_and_priority', 'africa_arab_websites'] as const) {
    for (const ch of channels) {
      if (out.length >= 1150) break;
      const country = normalizeCountryName(ch.country || 'International');
      const region = inferRegionFromCountry(country);
      const cats = Array.isArray(ch.categories) ? ch.categories.map((c) => c.toLowerCase()) : [];
      const isKids = cats.includes('kids') || cats.includes('animation');
      const isSports = cats.includes('sports');
      const isSouthSudan = ch.country === 'SS';

      const httpsStream = httpsStreamByChan.get(ch.id) || '';
      const rawStream = httpsStream || (isSouthSudan ? anyStreamByChan.get(ch.id) || '' : '');
      const website = ch.website && isSafeHttpUrl(ch.website) ? ch.website : '';

      if (pass === 'playable_and_priority') {
        if (!isSouthSudan && !httpsStream) continue;
        if (isSouthSudan && !rawStream && !website) {
          // Keep verified South Sudan broadcaster listing even if website wasn't in iptv-org metadata
          if (!incBucket('ss', 20)) continue;
        } else if (isSouthSudan) {
          if (!incBucket('ss', 20)) continue;
        } else if (isKids) {
          if (!incBucket('kids', 120)) continue;
        } else if (isSports) {
          if (!incBucket('sports', 80)) continue;
        } else {
          const regionCap = region === 'africa' || region === 'arabic' ? 160 : 90;
          if (!incBucket(`reg:${region}`, regionCap)) continue;
        }
      } else {
        if (isSouthSudan || httpsStream || !website) continue;
        if (region !== 'africa' && region !== 'arabic') continue;
        if (!incBucket(`web:${region}`, 90)) continue;
      }

      let subCategory = cats[0] ? `${cats[0][0].toUpperCase()}${cats[0].slice(1)}` : 'Television';
      if (isKids) subCategory = 'Kids & Animation';
      else if (isSports) subCategory = 'Sports TV';

      // SSBC TV: HTTP HLS stream + Official YouTube channel fallback (`q4-oSiDvaLc`)
      const isSsbc = ch.id === 'SSBCTV.ss';
      const playbackUrl = isSsbc ? 'https://www.youtube.com/watch?v=q4-oSiDvaLc' : rawStream;
      const youtubeId = isSsbc ? 'q4-oSiDvaLc' : '';
      const playbackKind = isSsbc ? 'youtube' : rawStream ? 'hls' : 'external';
      const sourceUrl = website || rawStream || 'https://iptv-org.github.io/';

      out.push({
        externalId: `iptv-${ch.id}`,
        domain: 'tv',
        subCategory,
        title: ch.name,
        titleAr: ch.name,
        summary: `${subCategory} · ${country}${playbackUrl ? ' with verified stream playback.' : ' via official broadcaster portal.'}`,
        summaryAr: `${subCategory} · ${country}${playbackUrl ? ' مع بث مباشر.' : ' عبر الموقع الرسمي.'}`,
        region,
        country,
        countryAr: country,
        language: region === 'arabic' ? 'Arabic' : 'Multilingual',
        creatorOrPublisher: ch.name,
        sourceProvider: 'IPTV-Org Public Directory',
        sourceUrl,
        playbackUrl,
        youtubeId,
        playbackKind,
        isPlayable: Boolean(playbackUrl),
        isLive: true,
        streamHealth: youtubeId ? 'verified' : playbackUrl ? 'untested' : 'external_only',
        thumbnailUrl: (ch.logo && isSafeHttpUrl(ch.logo) ? ch.logo : '') || logoByChan.get(ch.id) || '',
        publishedAt: now,
        eventDate: '',
        locationText: country,
        watchProviders: [youtubeId ? 'SSBC YouTube Official' : rawStream ? 'HLS Stream' : 'Official Website'],
        metricLabel: isKids ? 'Kids TV' : isSports ? 'Sports TV' : 'TV Directory',
        metricValue: null,
        isTrending: Boolean(playbackUrl && (isSouthSudan || isKids || region === 'africa' || region === 'arabic')),
        isFeatured: isSsbc,
        isApproved: true,
        isActive: true,
      });
    }
  }
  return out;
}

async function syncNewsRssFeeds(): Promise<UpsertUniverseCandidate[]> {
  const feeds: {
    url: string;
    publisher: string;
    subCategory: string;
    region: MediaRegion;
    country: string;
    language: string;
  }[] = [
    { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', publisher: 'BBC News', subCategory: 'World News', region: 'europe', country: 'United Kingdom', language: 'English' },
    { url: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml', publisher: 'BBC Africa', subCategory: 'African News', region: 'africa', country: 'Pan-African', language: 'English' },
    { url: 'https://feeds.bbci.co.uk/news/business/rss.xml', publisher: 'BBC Business', subCategory: 'Business News', region: 'international', country: 'United Kingdom', language: 'English' },
    { url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', publisher: 'BBC Technology', subCategory: 'Technology News', region: 'international', country: 'United Kingdom', language: 'English' },
    { url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', publisher: 'BBC Science', subCategory: 'Science News', region: 'international', country: 'United Kingdom', language: 'English' },
    { url: 'https://www.aljazeera.com/xml/rss/all.xml', publisher: 'Al Jazeera', subCategory: 'Breaking News', region: 'arabic', country: 'Qatar', language: 'English' },
    { url: 'https://rss.dw.com/rdf/rss-en-world', publisher: 'DW News', subCategory: 'World News', region: 'europe', country: 'Germany', language: 'English' },
    { url: 'https://www.france24.com/en/africa/rss', publisher: 'France 24 Africa', subCategory: 'African News', region: 'africa', country: 'France', language: 'English' },
    { url: 'https://www.france24.com/ar/rss', publisher: 'فرانس 24', subCategory: 'Arab News', region: 'arabic', country: 'France', language: 'Arabic' },
    { url: 'https://www.radiotamazuj.org/en/feed', publisher: 'Radio Tamazuj', subCategory: 'South Sudan News', region: 'south_sudan', country: 'South Sudan', language: 'English' },
    { url: 'https://www.eyeradio.org/feed/', publisher: 'Eye Radio Juba', subCategory: 'South Sudan News', region: 'south_sudan', country: 'South Sudan', language: 'English' },
    { url: 'https://www.africanews.com/feed/rss', publisher: 'Africanews', subCategory: 'African News', region: 'africa', country: 'Pan-African', language: 'English' },
  ];

  const settled = await Promise.allSettled(
    feeds.map(async (f) => {
      const xml = await safeFetchText(f.url, { timeoutMs: 6000 });
      return { feed: f, entries: parseRssOrAtomXml(xml, 10) };
    }),
  );

  const out: UpsertUniverseCandidate[] = [];
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const { feed, entries } = res.value;
    for (const e of entries) {
      out.push({
        externalId: `rss-${crypto.createHash('sha1').update(e.link).digest('hex').slice(0, 12)}`,
        domain: feed.subCategory === 'Technology News' || feed.subCategory === 'Science News' ? 'tech' : feed.subCategory === 'Business News' ? 'business' : 'news',
        subCategory: feed.subCategory,
        title: e.title,
        titleAr: feed.language === 'Arabic' ? e.title : e.title,
        summary: e.summary || `${feed.publisher} · ${feed.subCategory}`,
        summaryAr: e.summary || `${feed.publisher}`,
        region: feed.region,
        country: feed.country,
        countryAr: feed.country,
        language: feed.language,
        creatorOrPublisher: feed.publisher,
        sourceProvider: `${feed.publisher} RSS`,
        sourceUrl: e.link,
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: e.thumbnailUrl,
        publishedAt: new Date(e.publishedAt).toString() === 'Invalid Date' ? new Date().toISOString() : new Date(e.publishedAt).toISOString(),
        eventDate: '',
        locationText: feed.country,
        watchProviders: [feed.publisher],
        metricLabel: 'Official RSS',
        metricValue: null,
        isTrending: feed.subCategory === 'Breaking News' || feed.subCategory === 'South Sudan News',
        isFeatured: false,
        isApproved: true,
        isActive: true,
      });
    }
  }
  return out;
}

async function syncGdeltGlobalIndex(): Promise<UpsertUniverseCandidate[]> {
  interface GdeltArticle {
    url: string;
    title: string;
    seendate: string;
    socialimage?: string;
    domain: string;
    language: string;
    sourcecountry: string;
  }
  interface GdeltResp {
    articles?: GdeltArticle[];
  }
  // Issue one combined GDELT query per sync cycle with graceful fallback for slow upstream responses
  const primaryUrl =
    'https://api.gdeltproject.org/api/v2/doc/doc?query=(Africa%20OR%20%22South%20Sudan%22%20OR%20%22Artificial%20Intelligence%22)%20sourcelang:eng&mode=artlist&maxrecords=20&format=json';
  const fallbackUrl =
    'https://api.gdeltproject.org/api/v2/doc/doc?query=Africa%20sourcelang:eng&mode=artlist&maxrecords=15&format=json';

  let data: GdeltResp = {};
  try {
    data = await safeFetchJson<GdeltResp>(primaryUrl, { timeoutMs: 14000, retries: 0 });
  } catch {
    data = await safeFetchJson<GdeltResp>(fallbackUrl, { timeoutMs: 14000, retries: 0 });
  }
  const out: UpsertUniverseCandidate[] = [];

  for (const art of data.articles || []) {
    if (!art.title || !isSafeHttpUrl(art.url)) continue;
    const country = normalizeCountryName(art.sourcecountry || 'International');
    const titleLower = art.title.toLowerCase();
    let domain: UniverseDomain = 'news';
    let subCategory = 'Global Affairs';
    if (titleLower.includes('robot') || titleLower.includes('ai ') || titleLower.includes('artificial intelligence') || titleLower.includes('space')) {
      domain = 'tech';
      subCategory = 'Artificial Intelligence & Tech';
    } else if (titleLower.includes('afcfta') || titleLower.includes('startup') || titleLower.includes('business') || titleLower.includes('market')) {
      domain = 'business';
      subCategory = 'Global & African Business';
    } else if (titleLower.includes('festival') || titleLower.includes('summit') || titleLower.includes('conference')) {
      domain = 'event';
      subCategory = 'Summits & Events';
    }

    out.push({
      externalId: `gdelt-${crypto.createHash('sha1').update(art.url).digest('hex').slice(0, 12)}`,
      domain,
      subCategory,
      title: art.title.trim(),
      titleAr: art.title.trim(),
      summary: `Indexed via GDELT from ${art.domain} (${country}).`,
      summaryAr: `تقرير مفهرس من ${art.domain} (${country}).`,
      region: inferRegionFromCountry(country),
      country,
      countryAr: country,
      language: art.language || 'English',
      creatorOrPublisher: art.domain,
      sourceProvider: 'GDELT Global Project',
      sourceUrl: art.url,
      playbackUrl: '',
      youtubeId: '',
      playbackKind: 'external',
      isPlayable: false,
      isLive: false,
      streamHealth: 'external_only',
      thumbnailUrl: art.socialimage && isSafeHttpUrl(art.socialimage) ? art.socialimage : '',
      publishedAt: new Date().toISOString(),
      eventDate: '',
      locationText: country,
      watchProviders: [art.domain],
      metricLabel: 'GDELT Index',
      metricValue: null,
      isTrending: true,
      isFeatured: false,
      isApproved: true,
      isActive: true,
    });
  }
  return out;
}

async function syncEspnSportsAndFootball(): Promise<{
  fixtures: SportsFixture[];
  standings: SportsStanding[];
  items: UpsertUniverseCandidate[];
}> {
  const leagues: {
    sportPath: string;
    sportName: string;
    leagueSlug: string;
    leagueLabel: string;
    region: MediaRegion;
    country: string;
    hasStandings?: boolean;
  }[] = [
    { sportPath: 'soccer/caf.nations', sportName: 'football', leagueSlug: 'caf.nations', leagueLabel: 'Africa Cup of Nations / CAF', region: 'africa', country: 'Pan-African' },
    { sportPath: 'soccer/caf.champions', sportName: 'football', leagueSlug: 'caf.champions', leagueLabel: 'CAF Champions League', region: 'africa', country: 'Pan-African' },
    { sportPath: 'soccer/caf.confed', sportName: 'football', leagueSlug: 'caf.confed', leagueLabel: 'CAF Confederation Cup', region: 'africa', country: 'Pan-African' },
    { sportPath: 'soccer/eng.1', sportName: 'football', leagueSlug: 'eng.1', leagueLabel: 'English Premier League', region: 'europe', country: 'United Kingdom', hasStandings: true },
    { sportPath: 'soccer/esp.1', sportName: 'football', leagueSlug: 'esp.1', leagueLabel: 'La Liga', region: 'europe', country: 'Spain', hasStandings: true },
    { sportPath: 'soccer/ger.1', sportName: 'football', leagueSlug: 'ger.1', leagueLabel: 'Bundesliga', region: 'europe', country: 'Germany', hasStandings: true },
    { sportPath: 'soccer/ita.1', sportName: 'football', leagueSlug: 'ita.1', leagueLabel: 'Serie A', region: 'europe', country: 'Italy', hasStandings: true },
    { sportPath: 'soccer/fra.1', sportName: 'football', leagueSlug: 'fra.1', leagueLabel: 'Ligue 1', region: 'europe', country: 'France', hasStandings: true },
    { sportPath: 'soccer/uefa.champions', sportName: 'football', leagueSlug: 'uefa.champions', leagueLabel: 'UEFA Champions League', region: 'europe', country: 'Europe', hasStandings: true },
    { sportPath: 'soccer/fifa.world', sportName: 'football', leagueSlug: 'fifa.world', leagueLabel: 'FIFA World Cup / International', region: 'international', country: 'International' },
    { sportPath: 'soccer/ksa.1', sportName: 'football', leagueSlug: 'ksa.1', leagueLabel: 'Saudi Pro League', region: 'arabic', country: 'Saudi Arabia', hasStandings: true },
    { sportPath: 'soccer/afc.champions', sportName: 'football', leagueSlug: 'afc.champions', leagueLabel: 'AFC Champions League Elite', region: 'asia', country: 'Asia' },
    { sportPath: 'soccer/usa.1', sportName: 'football', leagueSlug: 'usa.1', leagueLabel: 'Major League Soccer (MLS)', region: 'north_america', country: 'United States', hasStandings: true },
    { sportPath: 'basketball/nba', sportName: 'basketball', leagueSlug: 'nba', leagueLabel: 'NBA Basketball', region: 'north_america', country: 'United States' },
    { sportPath: 'basketball/wnba', sportName: 'basketball', leagueSlug: 'wnba', leagueLabel: 'WNBA Basketball', region: 'north_america', country: 'United States' },
    { sportPath: 'basketball/mens-college-basketball', sportName: 'basketball', leagueSlug: 'mens-college-basketball', leagueLabel: 'NCAA Men\'s Basketball', region: 'north_america', country: 'United States' },
    { sportPath: 'tennis/atp', sportName: 'tennis', leagueSlug: 'atp', leagueLabel: 'ATP Tour Tennis', region: 'international', country: 'International' },
    { sportPath: 'racing/f1', sportName: 'formula1', leagueSlug: 'f1', leagueLabel: 'Formula 1 World Championship', region: 'international', country: 'International' },
    { sportPath: 'mma/ufc', sportName: 'boxing_mma', leagueSlug: 'ufc', leagueLabel: 'Combat Sports & Boxing', region: 'international', country: 'International' },
    { sportPath: 'golf/pga', sportName: 'golf', leagueSlug: 'pga', leagueLabel: 'PGA Tour Golf', region: 'international', country: 'International' },
    { sportPath: 'cricket/8676', sportName: 'cricket', leagueSlug: 'cricket-int', leagueLabel: 'International Cricket', region: 'international', country: 'International' },
    { sportPath: 'rugby/267979', sportName: 'rugby', leagueSlug: 'rugby-int', leagueLabel: 'Premiership & International Rugby', region: 'europe', country: 'United Kingdom' },
  ];

  interface EspnEvent {
    id: string;
    date: string;
    name: string;
    links?: { href: string }[];
    competitions?: {
      venue?: { fullName?: string };
      broadcasts?: { names?: string[] }[];
      status?: { type?: { state?: string; shortDetail?: string } };
      competitors?: {
        homeAway?: string;
        score?: string;
        team?: { displayName?: string };
      }[];
    }[];
  }
  interface EspnResp {
    events?: EspnEvent[];
    leagues?: { name?: string }[];
  }
  interface EspnStandingEntry {
    team?: { displayName?: string; logos?: { href?: string }[] };
    stats?: { name?: string; value?: number; displayValue?: string }[];
  }
  interface EspnStandingsResp {
    children?: {
      name?: string;
      standings?: { entries?: EspnStandingEntry[] };
    }[];
  }

  const settled = await Promise.allSettled(
    leagues.map(async (lg) => {
      const url = `https://site.api.espn.com/apis/site/v2/sports/${lg.sportPath}/scoreboard`;
      const data = await safeFetchJson<EspnResp>(url, { timeoutMs: 10000 });
      return { lg, data };
    }),
  );

  const standingsSettled = await Promise.allSettled(
    leagues
      .filter((lg) => lg.hasStandings)
      .map(async (lg) => {
        const url = `https://site.api.espn.com/apis/v2/sports/${lg.sportPath}/standings`;
        const data = await safeFetchJson<EspnStandingsResp>(url, { timeoutMs: 10000 });
        return { lg, data };
      }),
  );

  const fixtures: SportsFixture[] = [];
  const standings: SportsStanding[] = [];
  const items: UpsertUniverseCandidate[] = [];
  const now = new Date().toISOString();

  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const { lg, data } = res.value;
    for (const ev of (data.events || []).slice(0, 12)) {
      const comp = ev.competitions?.[0];
      const home = comp?.competitors?.find((c) => c.homeAway === 'home') || comp?.competitors?.[0];
      const away = comp?.competitors?.find((c) => c.homeAway === 'away') || comp?.competitors?.[1];
      const rawState = comp?.status?.type?.state || 'pre';
      const status: SportsFixture['status'] = rawState === 'in' ? 'live' : rawState === 'post' ? 'finished' : 'scheduled';
      const broadcasts = comp?.broadcasts?.flatMap((b) => b.names || []).filter(Boolean) || [];
      const officialUrl = ev.links?.[0]?.href && isSafeHttpUrl(ev.links[0].href) ? ev.links[0].href : 'https://www.espn.com/';
      const homeName = home?.team?.displayName || ev.name;
      const awayName = away?.team?.displayName || 'Event Field';

      fixtures.push({
        id: `fix-${lg.leagueSlug}-${ev.id}`,
        externalId: `${lg.leagueSlug}-${ev.id}`,
        sport: lg.sportName,
        leagueSlug: lg.leagueSlug,
        leagueName: lg.leagueLabel,
        region: lg.region,
        country: lg.country,
        homeTeam: homeName,
        awayTeam: awayName,
        homeScore: home?.score ?? '-',
        awayScore: away?.score ?? '-',
        status,
        statusDetail: comp?.status?.type?.shortDetail || status,
        kickoffAt: ev.date || now,
        venue: comp?.venue?.fullName || '',
        broadcasterName: broadcasts.length > 0 ? broadcasts.join(', ') : 'Official Broadcaster Portal (No free internal stream)',
        broadcasterUrl: officialUrl,
        isStreamAvailable: false,
        sourceProvider: 'ESPN Public Scoreboard',
        updatedAt: now,
      });

      items.push({
        externalId: `espn-${lg.leagueSlug}-${ev.id}`,
        domain: lg.sportName === 'football' ? 'football' : 'sports',
        subCategory: lg.leagueLabel,
        title: `${homeName} vs ${awayName}`,
        titleAr: `${homeName} ضد ${awayName}`,
        summary: `${lg.leagueLabel} · ${comp?.status?.type?.shortDetail || status}${broadcasts.length ? ` · Watch via: ${broadcasts.join(', ')}` : ''}`,
        summaryAr: `${lg.leagueLabel} · ${comp?.status?.type?.shortDetail || status}`,
        region: lg.region,
        country: lg.country,
        countryAr: lg.country,
        language: 'English',
        creatorOrPublisher: lg.leagueLabel,
        sourceProvider: 'ESPN Scoreboard API',
        sourceUrl: officialUrl,
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: status === 'live',
        streamHealth: 'external_only',
        thumbnailUrl: '',
        publishedAt: ev.date || now,
        eventDate: ev.date || now,
        locationText: comp?.venue?.fullName || lg.country,
        watchProviders: broadcasts.length ? broadcasts : ['Official Match Centre'],
        metricLabel: 'Match Status',
        metricValue: null,
        isTrending: status === 'live',
        isFeatured: false,
        isApproved: true,
        isActive: true,
      });
    }
  }

  for (const res of standingsSettled) {
    if (res.status !== 'fulfilled') continue;
    const { lg, data } = res.value;
    const entries = data.children?.[0]?.standings?.entries || [];
    entries.slice(0, 24).forEach((entry, idx) => {
      const teamName = entry.team?.displayName || '';
      if (!teamName) return;
      const statVal = (name: string, fallback = 0): number => {
        const s = entry.stats?.find((st) => st.name === name);
        if (!s) return fallback;
        const n = Number(s.value ?? s.displayValue);
        return Number.isFinite(n) ? n : fallback;
      };
      const rank = statVal('rank', idx + 1) || idx + 1;
      const teamSlug = teamName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
      standings.push({
        id: `std-${lg.leagueSlug}-${rank}-${teamSlug}`,
        leagueSlug: lg.leagueSlug,
        leagueName: lg.leagueLabel,
        region: lg.region,
        country: lg.country,
        rank,
        teamName,
        teamLogo: entry.team?.logos?.[0]?.href && isSafeHttpUrl(entry.team.logos[0].href) ? entry.team.logos[0].href : '',
        played: statVal('gamesPlayed'),
        won: statVal('wins'),
        drawn: statVal('ties'),
        lost: statVal('losses'),
        goalsFor: statVal('pointsFor'),
        goalsAgainst: statVal('pointsAgainst'),
        goalDiff: statVal('pointDifferential'),
        points: statVal('points'),
        updatedAt: now,
      });
    });
  }

  const officialBroadcasters: {
    id: string;
    domain: UniverseDomain;
    title: string;
    region: MediaRegion;
    country: string;
    sourceUrl: string;
    playbackUrl?: string;
    playbackKind?: UniverseItem['playbackKind'];
    summary: string;
  }[] = [
    {
      id: 'bcast-redbull-tv',
      domain: 'sports',
      title: 'Red Bull TV Live Sports & Events',
      region: 'international',
      country: 'Austria',
      sourceUrl: 'https://www.redbull.tv/en/events',
      playbackUrl: '',
      playbackKind: 'external',
      summary: 'Official Red Bull TV live events portal (direct Akamai HLS variant playlists currently return 404 / geo-restricted outside official player).',
    },
    {
      id: 'bcast-fifa-plus',
      domain: 'football',
      title: 'FIFA+ Official Global Football Streaming',
      region: 'international',
      country: 'International',
      sourceUrl: 'https://www.plus.fifa.com/',
      summary: 'Official FIFA live international matches, CAF qualifiers, women\'s football & archive.',
    },
    {
      id: 'bcast-caf-tv',
      domain: 'football',
      title: 'CAF TV Official African Football Portal',
      region: 'africa',
      country: 'Pan-African',
      sourceUrl: 'https://www.cafonline.com/',
      summary: 'Confederation of African Football official broadcasts, AFCON & Champions League.',
    },
    {
      id: 'bcast-olympics',
      domain: 'sports',
      title: 'Olympics Official Channel & World Athletics Events',
      region: 'international',
      country: 'International',
      sourceUrl: 'https://olympics.com/en/live/',
      summary: 'Official International Olympic Committee live competitions, qualifiers & replays.',
    },
    {
      id: 'bcast-bein-sports',
      domain: 'football',
      title: 'beIN SPORTS MENA & Global Official Broadcaster',
      region: 'arabic',
      country: 'Qatar',
      sourceUrl: 'https://www.beinsports.com/en-mena/',
      summary: 'Official Middle East & North Africa rights broadcaster for UEFA, CAF & Premier League.',
    },
    {
      id: 'bcast-ontime-sports',
      domain: 'football',
      title: 'OnTime Sports Official Egyptian Broadcaster',
      region: 'arabic',
      country: 'Egypt',
      sourceUrl: 'https://www.youtube.com/@OnTimeSports',
      summary: 'Official Egyptian Premier League & domestic cup rights broadcaster.',
    },
  ];

  for (const b of officialBroadcasters) {
    items.push({
      externalId: b.id,
      domain: b.domain,
      subCategory: 'Official Sports Broadcaster',
      title: b.title,
      titleAr: b.title,
      summary: b.summary,
      summaryAr: b.summary,
      region: b.region,
      country: b.country,
      countryAr: b.country,
      language: 'English / Arabic',
      creatorOrPublisher: b.title,
      sourceProvider: 'Official Sports Broadcaster Directory',
      sourceUrl: b.sourceUrl,
      playbackUrl: b.playbackUrl || '',
      youtubeId: '',
      playbackKind: b.playbackKind || 'external',
      isPlayable: Boolean(b.playbackUrl),
      isLive: Boolean(b.playbackUrl),
      streamHealth: b.playbackUrl ? 'verified' : 'external_only',
      thumbnailUrl: '',
      publishedAt: now,
      eventDate: '',
      locationText: b.country,
      watchProviders: [b.title],
      metricLabel: b.playbackUrl ? 'Verified Live Stream' : 'Official Rights Portal',
      metricValue: null,
      isTrending: true,
      isFeatured: true,
      isApproved: true,
      isActive: true,
    });
  }

  return { fixtures, standings, items };
}

async function syncTheSportsDb(): Promise<{
  fixtures: SportsFixture[];
  items: UpsertUniverseCandidate[];
}> {
  interface TsdbEvent {
    idEvent: string;
    strEvent: string;
    strSport: string;
    strLeague: string;
    strCountry?: string;
    strHomeTeam?: string;
    strAwayTeam?: string;
    intHomeScore?: string | null;
    intAwayScore?: string | null;
    dateEvent?: string;
    strTime?: string;
    strVenue?: string;
    strThumb?: string;
    strVideo?: string;
  }
  const leagueIds: { id: string; sport: string; country: string; region: MediaRegion }[] = [
    { id: '4328', sport: 'football', country: 'United Kingdom', region: 'europe' },
    { id: '4335', sport: 'football', country: 'Spain', region: 'europe' },
    { id: '4480', sport: 'football', country: 'Europe', region: 'europe' },
    { id: '4829', sport: 'football', country: 'Egypt', region: 'arabic' },
    { id: '4391', sport: 'american_football', country: 'United States', region: 'north_america' },
    { id: '4387', sport: 'basketball', country: 'United States', region: 'north_america' },
    { id: '4424', sport: 'baseball', country: 'United States', region: 'north_america' },
    { id: '4461', sport: 'cricket', country: 'Australia', region: 'oceania' },
    { id: '5529', sport: 'cricket', country: 'Bangladesh', region: 'asia' },
    { id: '4414', sport: 'rugby', country: 'International', region: 'international' },
    { id: '4370', sport: 'formula1', country: 'International', region: 'international' },
  ];

  const settled = await Promise.allSettled(
    leagueIds.map(async (l) => {
      const url = `https://www.thesportsdb.com/api/v1/json/123/eventspastleague.php?id=${l.id}`;
      const data = await safeFetchJson<{ events?: TsdbEvent[] }>(url, { timeoutMs: 9000 });
      return { l, events: (data.events || []).slice(0, 6) };
    }),
  );

  const fixtures: SportsFixture[] = [];
  const items: UpsertUniverseCandidate[] = [];
  const now = new Date().toISOString();

  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const { l, events } = res.value;
    for (const ev of events) {
      if (!ev.strEvent) continue;
      const vidUrl = ev.strVideo && isSafeHttpUrl(ev.strVideo) ? ev.strVideo : '';
      const hasScore = ev.intHomeScore != null && ev.intAwayScore != null;
      const country = normalizeCountryName(ev.strCountry || l.country);
      const region = inferRegionFromCountry(country) || l.region;
      fixtures.push({
        id: `fix-tsdb-${ev.idEvent}`,
        externalId: `tsdb-${ev.idEvent}`,
        sport: l.sport,
        leagueSlug: l.id,
        leagueName: ev.strLeague || l.sport,
        region,
        country,
        homeTeam: ev.strHomeTeam || ev.strEvent,
        awayTeam: ev.strAwayTeam || 'Competition',
        homeScore: hasScore ? String(ev.intHomeScore) : '-',
        awayScore: hasScore ? String(ev.intAwayScore) : '-',
        status: hasScore ? 'finished' : 'scheduled',
        statusDetail: hasScore ? 'Final Result' : 'Scheduled',
        kickoffAt: ev.dateEvent ? `${ev.dateEvent}T${ev.strTime || '12:00:00'}Z` : now,
        venue: ev.strVenue || '',
        broadcasterName: vidUrl ? 'Official Highlights Clip' : 'Licensed Rights Holder',
        broadcasterUrl: vidUrl || 'https://www.thesportsdb.com/',
        isStreamAvailable: Boolean(vidUrl),
        sourceProvider: 'TheSportsDB',
        updatedAt: now,
      });

      items.push({
        externalId: `tsdb-item-${ev.idEvent}`,
        domain: l.sport === 'football' ? 'football' : 'sports',
        subCategory: ev.strLeague || l.sport,
        title: ev.strEvent,
        titleAr: ev.strEvent,
        summary: `${ev.strLeague || l.sport} · ${hasScore ? `Result: ${ev.intHomeScore} - ${ev.intAwayScore}` : ev.dateEvent || ''}`,
        summaryAr: `${ev.strLeague || l.sport}`,
        region,
        country,
        countryAr: country,
        language: 'English',
        creatorOrPublisher: ev.strLeague || 'TheSportsDB',
        sourceProvider: 'TheSportsDB',
        sourceUrl: vidUrl || 'https://www.thesportsdb.com/',
        playbackUrl: vidUrl,
        youtubeId: '',
        playbackKind: vidUrl ? 'youtube' : 'external',
        isPlayable: Boolean(vidUrl),
        isLive: false,
        streamHealth: vidUrl ? 'untested' : 'external_only',
        thumbnailUrl: ev.strThumb && isSafeHttpUrl(ev.strThumb) ? ev.strThumb : '',
        publishedAt: ev.dateEvent || now,
        eventDate: ev.dateEvent || '',
        locationText: ev.strVenue || country,
        watchProviders: vidUrl ? ['Official Video Highlight'] : ['TheSportsDB Record'],
        metricLabel: 'Match Record',
        metricValue: null,
        isTrending: false,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      });
    }
  }
  return { fixtures, items };
}

async function syncItunesCatalogue(): Promise<UpsertUniverseCandidate[]> {
  interface ItunesResult {
    trackId?: number;
    collectionId?: number;
    artistName?: string;
    trackName?: string;
    collectionName?: string;
    previewUrl?: string;
    trackViewUrl?: string;
    collectionViewUrl?: string;
    artworkUrl100?: string;
    primaryGenreName?: string;
    shortDescription?: string;
    longDescription?: string;
    country?: string;
    releaseDate?: string;
  }

  const queries: { term: string; media: string; domain: UniverseDomain; sub: string; country: string; region: MediaRegion; lang?: string }[] = [
    // South Sudan & East Africa
    { term: 'South Sudan music', media: 'music', domain: 'music', sub: 'South Sudanese & East African Music', country: 'South Sudan', region: 'south_sudan' },
    { term: 'Uganda Kenya Tanzania Bongo', media: 'music', domain: 'music', sub: 'South Sudanese & East African Music', country: 'Uganda', region: 'africa' },
    // Africa
    { term: 'Afrobeats Nigeria Ghana', media: 'music', domain: 'music', sub: 'African Music', country: 'Nigeria', region: 'africa' },
    { term: 'South Africa Amapiano', media: 'music', domain: 'music', sub: 'African Music', country: 'South Africa', region: 'africa' },
    { term: 'Congo Rumba Soukous', media: 'music', domain: 'music', sub: 'African Music', country: 'DR Congo', region: 'africa' },
    // Arabic
    { term: 'Arabic Pop Classics Amr Diab Fairuz', media: 'music', domain: 'music', sub: 'Arabic Music', country: 'Egypt', region: 'arabic', lang: 'Arabic' },
    { term: 'Maghreb Rai Chaabi Morocco', media: 'music', domain: 'music', sub: 'Arabic Music', country: 'Morocco', region: 'arabic', lang: 'Arabic' },
    // European
    { term: 'British Pop UK Hits', media: 'music', domain: 'music', sub: 'European Music', country: 'United Kingdom', region: 'europe' },
    { term: 'French Pop Chanson', media: 'music', domain: 'music', sub: 'European Music', country: 'France', region: 'europe' },
    { term: 'European Classical Beethoven Mozart', media: 'music', domain: 'music', sub: 'European Music', country: 'Germany', region: 'europe' },
    // American (North & South America)
    { term: 'American Hip Hop Jazz Country Soul', media: 'music', domain: 'music', sub: 'American Music', country: 'United States', region: 'north_america' },
    { term: 'Latin Pop Bossa Nova Brazil', media: 'music', domain: 'music', sub: 'American Music', country: 'Brazil', region: 'south_america' },
    // Asian
    { term: 'K-Pop Seoul Korea BTS Blackpink', media: 'music', domain: 'music', sub: 'Asian Music', country: 'South Korea', region: 'asia' },
    { term: 'Bollywood Hindi India Film Songs', media: 'music', domain: 'music', sub: 'Asian Music', country: 'India', region: 'asia' },
    { term: 'J-Pop Tokyo Japan City Pop', media: 'music', domain: 'music', sub: 'Asian Music', country: 'Japan', region: 'asia' },
    // Podcasts
    { term: 'Africa Tech Business', media: 'podcast', domain: 'podcast', sub: 'African Business & Tech Podcasts', country: 'Pan-African', region: 'africa' },
    { term: 'Football World Podcast', media: 'podcast', domain: 'podcast', sub: 'Sports Podcasts', country: 'International', region: 'international' },
  ];

  const settled = await Promise.allSettled(
    queries.map(async (q) => {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q.term)}&media=${q.media}&limit=8`;
      const data = await safeFetchJson<{ results?: ItunesResult[] }>(url, { timeoutMs: 7000 });
      return { q, results: data.results || [] };
    }),
  );

  const out: UpsertUniverseCandidate[] = [];
  const now = new Date().toISOString();
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const { q, results } = res.value;
    for (const r of results) {
      const title = r.trackName || r.collectionName;
      const sourceUrl = r.trackViewUrl || r.collectionViewUrl || '';
      if (!title || !isSafeHttpUrl(sourceUrl)) continue;
      const preview = r.previewUrl && isSafeHttpUrl(r.previewUrl) ? r.previewUrl : '';
      const subCategory = r.primaryGenreName ? `${q.sub} · ${r.primaryGenreName}` : q.sub;
      out.push({
        externalId: `itunes-${r.trackId || r.collectionId || crypto.randomUUID()}`,
        domain: q.domain,
        subCategory,
        title: `${title}${r.artistName ? ` — ${r.artistName}` : ''}`,
        titleAr: `${title}${r.artistName ? ` — ${r.artistName}` : ''}`,
        summary: `${q.sub}${r.primaryGenreName ? ` (${r.primaryGenreName})` : ''}${preview ? ' · Playable preview' : ' · Official provider link'}`,
        summaryAr: `${q.sub}${r.primaryGenreName ? ` (${r.primaryGenreName})` : ''}`,
        region: q.region,
        country: q.country,
        countryAr: q.country,
        language: q.lang || 'English / Multilingual',
        creatorOrPublisher: r.artistName || 'Authorized Artist',
        sourceProvider: 'Apple Catalogue API',
        sourceUrl,
        playbackUrl: preview,
        youtubeId: '',
        playbackKind: preview ? 'audio' : 'external',
        isPlayable: Boolean(preview),
        isLive: false,
        streamHealth: preview ? 'verified' : 'external_only',
        thumbnailUrl: r.artworkUrl100 && isSafeHttpUrl(r.artworkUrl100) ? r.artworkUrl100 : '',
        publishedAt: r.releaseDate || now,
        eventDate: '',
        locationText: q.country,
        watchProviders: ['Apple Music / iTunes Official'],
        metricLabel: 'Catalogue Release',
        metricValue: null,
        isTrending: q.region === 'south_sudan' || q.region === 'africa' || q.region === 'arabic',
        isFeatured: false,
        isApproved: true,
        isActive: true,
      });
    }
  }

  // Genuine New Releases & Regional Cinema via Apple iTunes Top Movies RSS + Batch Lookup (playable .m4v trailers)
  const movieStorefronts: { cc: string; country: string; region: MediaRegion; category: 'global' | 'regional' }[] = [
    { cc: 'us', country: 'United States', region: 'north_america', category: 'global' },
    { cc: 'gb', country: 'United Kingdom', region: 'europe', category: 'global' },
    { cc: 'eg', country: 'Egypt', region: 'arabic', category: 'regional' },
    { cc: 'ng', country: 'Nigeria', region: 'africa', category: 'regional' },
    { cc: 'za', country: 'South Africa', region: 'africa', category: 'regional' },
    { cc: 'in', country: 'India', region: 'asia', category: 'regional' },
    { cc: 'jp', country: 'Japan', region: 'asia', category: 'regional' },
    { cc: 'kr', country: 'South Korea', region: 'asia', category: 'regional' },
    { cc: 'fr', country: 'France', region: 'europe', category: 'regional' },
    { cc: 'br', country: 'Brazil', region: 'south_america', category: 'regional' },
  ];

  interface RssMovieFeed {
    feed?: {
      entry?: {
        id?: { attributes?: { 'im:id'?: string } };
      }[];
    };
  }

  const rssSettled = await Promise.allSettled(
    movieStorefronts.map(async (sf) => {
      const rss = await safeFetchJson<RssMovieFeed>(
        `https://itunes.apple.com/${sf.cc}/rss/topmovies/limit=15/json`,
        { timeoutMs: 7000 },
      );
      const ids = (rss.feed?.entry || [])
        .map((e) => e.id?.attributes?.['im:id'])
        .filter((id): id is string => Boolean(id));
      if (ids.length === 0) return { sf, movies: [] as ItunesResult[] };
      const lookup = await safeFetchJson<{ results?: ItunesResult[] }>(
        `https://itunes.apple.com/lookup?id=${ids.slice(0, 15).join(',')}&country=${sf.cc}`,
        { timeoutMs: 7000 },
      );
      return { sf, movies: lookup.results || [] };
    }),
  );

  const seenMovieTitles = new Set<string>();
  for (const res of rssSettled) {
    if (res.status !== 'fulfilled') continue;
    const { sf, movies } = res.value;
    for (const m of movies) {
      const title = (m.trackName || m.collectionName || '').trim();
      const sourceUrl = m.trackViewUrl || m.collectionViewUrl || '';
      if (!title || !isSafeHttpUrl(sourceUrl)) continue;
      const releaseYear = m.releaseDate ? Number(m.releaseDate.slice(0, 4)) : 0;
      const baseTitleKey = title.replace(/\s*\(\d{4}\)$/, '').trim().toLowerCase();
      if (seenMovieTitles.has(baseTitleKey)) continue;
      seenMovieTitles.add(baseTitleKey);

      const formattedTitle =
        releaseYear && !title.includes(`(${releaseYear})`) ? `${title} (${releaseYear})` : title;
      const isNewRelease = sf.category === 'global' && releaseYear >= 2023;
      const subCategory =
        sf.category === 'regional'
          ? `Regional Cinema · ${m.primaryGenreName || sf.country}`
          : isNewRelease
            ? `New Release Cinema · ${m.primaryGenreName || 'Feature Film'}`
            : `International Cinema · ${m.primaryGenreName || 'Feature Film'}`;
      const preview = m.previewUrl && isSafeHttpUrl(m.previewUrl) ? m.previewUrl : '';
      const summaryBase = (m.shortDescription || m.longDescription || `${sf.country} cinema catalogue`).replace(/\s+/g, ' ').trim();

      out.push({
        externalId: `itunes-mv-${sf.cc}-${m.trackId || m.collectionId || crypto.randomUUID()}`,
        domain: 'movie',
        subCategory,
        title: formattedTitle,
        titleAr: formattedTitle,
        summary: summaryBase.slice(0, 300),
        summaryAr: `${subCategory} · ${sf.country}`,
        region: sf.region,
        country: sf.country,
        countryAr: sf.country,
        language: sf.cc === 'eg' ? 'Arabic' : sf.cc === 'fr' ? 'French' : sf.cc === 'jp' ? 'Japanese' : sf.cc === 'kr' ? 'Korean' : 'English / Multilingual',
        creatorOrPublisher: m.artistName || `${sf.country} Cinema`,
        sourceProvider: 'Apple TV / iTunes Top Movies',
        sourceUrl,
        playbackUrl: preview,
        youtubeId: '',
        playbackKind: preview ? 'mp4' : 'external',
        isPlayable: Boolean(preview),
        isLive: false,
        streamHealth: preview ? 'verified' : 'external_only',
        thumbnailUrl: m.artworkUrl100 && isSafeHttpUrl(m.artworkUrl100) ? m.artworkUrl100.replace('100x100', '400x400') : '',
        publishedAt: m.releaseDate || now,
        eventDate: '',
        locationText: sf.country,
        watchProviders: ['Apple TV Official', preview ? 'Trailer MP4 Preview' : 'Official Storefront'],
        metricLabel: sf.category === 'regional' ? `${sf.country} Box Office` : 'Global Release',
        metricValue: releaseYear || null,
        isTrending: isNewRelease || sf.region === 'africa' || sf.region === 'arabic',
        isFeatured: isNewRelease && sf.cc === 'us',
        isApproved: true,
        isActive: true,
      });
    }
  }

  return out;
}

async function syncArchiveCinema(): Promise<UpsertUniverseCandidate[]> {
  interface ArchiveSearchDoc {
    identifier: string;
    title: string;
    creator?: string | string[];
    year?: string | number;
    description?: string | string[];
    language?: string | string[];
    subject?: string | string[];
  }
  interface ArchiveFileMeta {
    name: string;
    format?: string;
    source?: string;
    size?: string;
  }

  const queries = [
    'collection:(feature_films)+AND+mediatype:(movies)+AND+year:[1920+TO+1995]+AND+NOT+subject:(sex+OR+adult+OR+erotica+OR+nazi+OR+propaganda)',
    'collection:(animationandcartoons)+AND+mediatype:(movies)+AND+year:[1930+TO+1995]+AND+NOT+subject:(sex+OR+adult+OR+erotica)',
  ];

  const searchRes = await Promise.allSettled(
    queries.map((q) =>
      safeFetchJson<{ response?: { docs?: ArchiveSearchDoc[] } }>(
        `https://archive.org/advancedsearch.php?q=${q}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=description&fl[]=language&fl[]=subject&sort[]=downloads+desc&rows=35&page=1&output=json`,
        { timeoutMs: 10000 },
      ),
    ),
  );

  const blockedWords = ['sex', 'erotica', 'porn', 'nazi', 'xxx', 'adult only', 'playgirl', 'swedish erotica', 'nudist'];
  const rawDocs: ArchiveSearchDoc[] = [];
  const seenIds = new Set<string>();
  for (const res of searchRes) {
    if (res.status !== 'fulfilled') continue;
    for (const d of res.value.response?.docs || []) {
      if (!d.identifier || !d.title || seenIds.has(d.identifier)) continue;
      const hay = `${d.title} ${Array.isArray(d.subject) ? d.subject.join(' ') : d.subject || ''}`.toLowerCase();
      if (blockedWords.some((w) => hay.includes(w))) continue;
      seenIds.add(d.identifier);
      rawDocs.push(d);
    }
  }

  const selected = rawDocs.slice(0, 42);
  const metaResults: { doc: ArchiveSearchDoc; mp4Url: string }[] = [];
  for (let i = 0; i < selected.length; i += 7) {
    const chunk = selected.slice(i, i + 7);
    const chunkRes = await Promise.allSettled(
      chunk.map(async (doc) => {
        const meta = await safeFetchJson<{ result?: ArchiveFileMeta[] }>(
          `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`,
          { timeoutMs: 7500, retries: 0 },
        );
        const files = meta.result || [];
        const mp4 =
          files.find((f) => f.name.endsWith('.mp4') && f.format === 'MPEG4') ||
          files.find((f) => f.name.endsWith('.mp4'));
        if (!mp4) return null;
        return {
          doc,
          mp4Url: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${mp4.name.split('/').map(encodeURIComponent).join('/')}`,
        };
      }),
    );
    for (const r of chunkRes) {
      if (r.status === 'fulfilled' && r.value) metaResults.push(r.value);
    }
  }

  const now = new Date().toISOString();
  return metaResults.map(({ doc, mp4Url }) => {
    const creator = Array.isArray(doc.creator) ? doc.creator[0] : doc.creator || 'Public Domain Archive';
    const descRaw = Array.isArray(doc.description) ? doc.description[0] : doc.description || '';
    const descClean = descRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const yearNum = Number(doc.year) || 1960;
    const lang = Array.isArray(doc.language) ? doc.language[0] : doc.language || 'English';

    return {
      externalId: `ia-${doc.identifier}`,
      domain: 'movie',
      subCategory: 'Classic Cinema · Public Domain',
      title: `${doc.title.trim()}${yearNum ? ` (${yearNum})` : ''}`,
      titleAr: `${doc.title.trim()}${yearNum ? ` (${yearNum})` : ''}`,
      summary: descClean.slice(0, 280) || `Classic public-domain feature film (${yearNum}) preserved at Internet Archive.`,
      summaryAr: descClean.slice(0, 280) || `فيلم كلاسيكي من الأرشيف العالمي (${yearNum}).`,
      region: 'international',
      country: 'International',
      countryAr: 'دولي',
      language: lang,
      creatorOrPublisher: creator,
      sourceProvider: 'Internet Archive Public Domain Cinema',
      sourceUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
      playbackUrl: mp4Url,
      youtubeId: '',
      playbackKind: 'mp4',
      isPlayable: true,
      isLive: false,
      streamHealth: 'verified',
      thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
      publishedAt: yearNum >= 1900 && yearNum <= 2026 ? `${yearNum}-01-01T00:00:00Z` : now,
      eventDate: '',
      locationText: 'Internet Archive Global Library',
      watchProviders: ['ONE JUNUBI Cinema Player', 'Internet Archive'],
      metricLabel: 'Classic Release Year',
      metricValue: yearNum,
      isTrending: true,
      isFeatured: false,
      isApproved: true,
      isActive: true,
    };
  });
}

async function syncTvMazeSeries(): Promise<UpsertUniverseCandidate[]> {
  interface TvMazeShow {
    id: number;
    name: string;
    url: string;
    type?: string;
    language?: string;
    genres?: string[];
    premiered?: string;
    rating?: { average?: number | null };
    network?: { name?: string; country?: { name?: string } };
    webChannel?: { name?: string; country?: { name?: string } | null };
    image?: { medium?: string };
    summary?: string;
  }
  const regionalSearchTerms = ['egypt', 'arabic', 'india', 'russia', 'africa', 'nigeria'];
  const [page0, page1, ...searchResults] = await Promise.allSettled([
    safeFetchJson<TvMazeShow[]>('https://api.tvmaze.com/shows?page=0', { timeoutMs: 7000 }),
    safeFetchJson<TvMazeShow[]>('https://api.tvmaze.com/shows?page=1', { timeoutMs: 7000 }),
    ...regionalSearchTerms.map((term) =>
      safeFetchJson<{ show: TvMazeShow }[]>(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(term)}`, { timeoutMs: 6500 }),
    ),
  ]);
  const showMap = new Map<number, TvMazeShow>();
  if (page0.status === 'fulfilled') {
    for (const s of page0.value.slice(0, 45)) showMap.set(s.id, s);
  }
  if (page1.status === 'fulfilled') {
    for (const s of page1.value.slice(0, 35)) showMap.set(s.id, s);
  }
  for (const res of searchResults) {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      for (const entry of res.value.slice(0, 8)) {
        if (entry?.show?.id) showMap.set(entry.show.id, entry.show);
      }
    }
  }
  const shows = Array.from(showMap.values());
  const now = new Date().toISOString();
  const out: UpsertUniverseCandidate[] = [];
  for (const s of shows) {
    if (!s.name || !isSafeHttpUrl(s.url)) continue;
    const rawCountry =
      s.network?.country?.name ||
      s.webChannel?.country?.name ||
      (s.language === 'Arabic' ? 'Egypt' : s.language === 'Hindi' ? 'India' : s.language === 'Russian' ? 'Russia' : 'International');
    const country = normalizeCountryName(rawCountry);
    const cleanSummary = (s.summary || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const genres = s.genres && s.genres.length > 0 ? s.genres : [s.type || 'Drama & Series'];
    out.push({
      externalId: `tvmaze-${s.id}`,
      domain: 'series',
      genres,
      releaseYear: s.premiered ? Number(s.premiered.slice(0, 4)) || null : null,
      subCategory: genres[0] || 'Drama & Series',
      title: s.name,
      titleAr: s.name,
      summary: cleanSummary.slice(0, 260) || `${genres.join(', ')} (${country})`,
      summaryAr: cleanSummary.slice(0, 260) || `${genres.join(', ')}`,
      region: inferRegionFromCountry(country),
      country,
      countryAr: country,
      language: s.language || 'English',
      creatorOrPublisher: s.network?.name || s.webChannel?.name || 'Television Network',
      sourceProvider: 'TVMaze Official Directory',
      sourceUrl: s.url,
      playbackUrl: '',
      youtubeId: '',
      playbackKind: 'external',
      isPlayable: false,
      isLive: false,
      streamHealth: 'external_only',
      thumbnailUrl: s.image?.medium && isSafeHttpUrl(s.image.medium) ? s.image.medium : '',
      publishedAt: s.premiered ? `${s.premiered}T00:00:00Z` : now,
      eventDate: '',
      locationText: country,
      watchProviders: [s.network?.name || s.webChannel?.name || 'Authorized TV Network'],
      metricLabel: 'Viewer Rating',
      metricValue: s.rating?.average ? Math.round(s.rating.average * 10) : null,
      isTrending: (s.rating?.average ?? 0) >= 8.2,
      isFeatured: false,
      isApproved: true,
      isActive: true,
    });
  }
  return out;
}

export async function fetchAndCacheSeriesEpisodes(
  db: DatabaseSync,
  seriesId: string,
): Promise<{ series: UniverseItem | null; episodes: SeriesEpisode[] }> {
  const row = db.prepare('SELECT * FROM universe_items WHERE id = ?').get(seriesId) as Record<string, unknown> | undefined;
  if (!row) return { series: null, episodes: [] };
  const series = mapUniverseRow(row);

  const cached = db
    .prepare(`
      SELECT id, series_id AS seriesId, external_id AS externalId, season_number AS seasonNumber,
             episode_number AS episodeNumber, title, air_date AS airDate, runtime_minutes AS runtimeMinutes,
             summary, stream_or_source_url AS streamOrSourceUrl, playback_kind AS playbackKind,
             thumbnail_url AS thumbnailUrl, updated_at AS updatedAt
      FROM series_episodes
      WHERE series_id = ?
      ORDER BY season_number ASC, episode_number ASC
    `)
    .all(series.id) as unknown as SeriesEpisode[];

  if (cached.length > 0) {
    return { series, episodes: cached };
  }

  const tvMazeMatch = series.externalId.match(/^tvmaze-(\d+)$/);
  if (!tvMazeMatch) {
    return { series, episodes: [] };
  }

  try {
    interface TvMazeEp {
      id: number;
      season: number;
      number: number | null;
      name: string;
      airdate?: string;
      runtime?: number | null;
      summary?: string;
      url?: string;
      image?: { medium?: string };
    }
    const rawEps = await safeFetchJson<TvMazeEp[]>(`https://api.tvmaze.com/shows/${tvMazeMatch[1]}/episodes`, {
      timeoutMs: 6500,
    });
    const now = new Date().toISOString();
    const insertEp = db.prepare(`
      INSERT OR REPLACE INTO series_episodes (
        id, series_id, external_id, season_number, episode_number, title, air_date,
        runtime_minutes, summary, stream_or_source_url, playback_kind, thumbnail_url, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const result: SeriesEpisode[] = [];
    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const ep of rawEps.slice(0, 120)) {
        const epNum = ep.number ?? 1;
        const seasonNum = ep.season || 1;
        const epId = `ep-${series.id}-s${seasonNum}-e${epNum}`;
        const cleanSummary = (ep.summary || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260);
        const epUrl = ep.url && isSafeHttpUrl(ep.url) ? ep.url : series.sourceUrl;
        const thumb = ep.image?.medium && isSafeHttpUrl(ep.image.medium) ? ep.image.medium : series.thumbnailUrl;
        insertEp.run(
          epId,
          series.id,
          `tvmaze-ep-${ep.id}`,
          seasonNum,
          epNum,
          ep.name || `Episode ${epNum}`,
          ep.airdate || '',
          ep.runtime ?? null,
          cleanSummary,
          epUrl,
          'external',
          thumb,
          now,
        );
        result.push({
          id: epId,
          seriesId: series.id,
          externalId: `tvmaze-ep-${ep.id}`,
          seasonNumber: seasonNum,
          episodeNumber: epNum,
          title: ep.name || `Episode ${epNum}`,
          airDate: ep.airdate || '',
          runtimeMinutes: ep.runtime ?? null,
          summary: cleanSummary,
          streamOrSourceUrl: epUrl,
          playbackKind: 'external',
          thumbnailUrl: thumb,
          updatedAt: now,
        });
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
    return { series, episodes: result };
  } catch {
    return { series, episodes: [] };
  }
}

function classifyCompanyPostCategory(title: string): CompanySocialCategory {
  const t = title.toLowerCase();
  if (t.includes('comedy') || t.includes('laugh') || t.includes('prank') || t.includes('funny')) return 'Comedy';
  if (t.includes('interview') || t.includes('talk')) return 'Interviews';
  if (t.includes('news') || t.includes('update') || t.includes('report')) return 'News';
  if (t.includes('event') || t.includes('live') || t.includes('concert') || t.includes('festival')) return 'Events';
  if (t.includes('promo') || t.includes('teaser') || t.includes('trailer')) return 'Promotions';
  if (t.includes('dj') || t.includes('mix') || t.includes('remix') || t.includes('music') || t.includes('song') || t.includes('beat')) return 'Music';
  return 'Entertainment';
}

export async function syncCompanyYoutubeFeed(db: DatabaseSync): Promise<{
  ok: boolean;
  synced: number;
  error?: string;
}> {
  const acc = db
    .prepare("SELECT * FROM company_social_accounts WHERE platform = 'youtube' LIMIT 1")
    .get() as Record<string, unknown> | undefined;
  const channelId = String(acc?.channel_id || 'UCrDUGUB5CF-OZFj1kE2nbKw');
  const accountId = String(acc?.id || 'csa-youtube');
  const now = new Date().toISOString();

  try {
    const xml = await safeFetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, {
      timeoutMs: 7500,
    });
    const entries = parseRssOrAtomXml(xml, 15);
    const insertPost = db.prepare(`
      INSERT OR REPLACE INTO company_social_posts (
        id, platform, account_id, external_id, category, title, title_ar, summary, summary_ar,
        media_url, playback_url, youtube_id, thumbnail_url, status, is_featured, published_at, created_at
      ) VALUES (?, 'youtube', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', 1, ?, ?)
    `);

    const items: UpsertUniverseCandidate[] = [];
    let count = 0;
    for (const e of entries) {
      if (!e.youtubeId) continue;
      const category = classifyCompanyPostCategory(e.title);
      const postId = `csp-yt-${e.youtubeId}`;
      const thumb = e.thumbnailUrl || `https://i.ytimg.com/vi/${e.youtubeId}/hqdefault.jpg`;
      insertPost.run(
        postId,
        accountId,
        e.youtubeId,
        category,
        e.title,
        e.title,
        e.summary || 'Published on ONE JUNUBI Official YouTube (@onejunubi).',
        e.summary || 'منشور على قناة ONE JUNUBI الرسمية على يوتيوب.',
        e.link,
        e.link,
        e.youtubeId,
        thumb,
        e.publishedAt,
        now,
      );
      items.push({
        externalId: `oj-yt-${e.youtubeId}`,
        domain: category === 'Music' ? 'music' : 'video',
        subCategory: `ONE JUNUBI Official · ${category}`,
        title: e.title,
        titleAr: e.title,
        summary: e.summary || 'ONE JUNUBI Official YouTube Channel (@onejunubi).',
        summaryAr: e.summary || 'قناة ONE JUNUBI الرسمية.',
        region: 'south_sudan',
        country: 'South Sudan',
        countryAr: 'جنوب السودان',
        language: 'English / Arabic / Multilingual',
        creatorOrPublisher: 'ONE JUNUBI Official',
        sourceProvider: 'ONE JUNUBI Official YouTube (@onejunubi)',
        sourceUrl: e.link,
        playbackUrl: e.link,
        youtubeId: e.youtubeId,
        playbackKind: 'youtube',
        isPlayable: true,
        isLive: false,
        streamHealth: 'verified',
        thumbnailUrl: thumb,
        publishedAt: e.publishedAt,
        eventDate: '',
        locationText: 'Cairo / Juba · Official ONE JUNUBI Channel',
        watchProviders: ['ONE JUNUBI Official YouTube'],
        metricLabel: 'Official Channel Video',
        metricValue: null,
        isTrending: true,
        isFeatured: true,
        isApproved: true,
        isActive: true,
      });
      count++;
    }
    if (items.length > 0) {
      upsertUniverseBatch(db, items);
    }
    db.prepare(`
      UPDATE company_social_accounts
      SET connection_status = 'rss_connected', sync_error = '', last_sync_at = ?, items_synced = ?
      WHERE id = ?
    `).run(now, count, accountId);

    return { ok: true, synced: count };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to sync @onejunubi YouTube feed';
    db.prepare(`
      UPDATE company_social_accounts
      SET connection_status = 'error', sync_error = ?, last_sync_at = ?
      WHERE id = ?
    `).run(message, now, accountId);
    return { ok: false, synced: 0, error: message };
  }
}

async function syncYouTubeOfficialFeeds(db: DatabaseSync): Promise<UpsertUniverseCandidate[]> {
  // Sync ONE JUNUBI official company YouTube channel into Company Social Centre + Universe
  await syncCompanyYoutubeFeed(db);

  // Verified official public YouTube channel RSS feeds (zero API key required, all pre-verified HTTP 200)
  const channels: { channelId: string; name: string; domain: UniverseDomain; sub: string; region: MediaRegion; country: string; lang: string }[] = [
    // ONE JUNUBI & South Sudan Official Channels
    { channelId: 'UCrDUGUB5CF-OZFj1kE2nbKw', name: 'ONE JUNUBI Official (@onejunubi)', domain: 'video', sub: 'ONE JUNUBI Official · Entertainment', region: 'south_sudan', country: 'South Sudan', lang: 'English / Arabic' },
    { channelId: 'UCXG4tODjjS58Rd-zkdRUGzg', name: 'SSBC South Sudan Official', domain: 'tv', sub: 'South Sudan Official TV', region: 'south_sudan', country: 'South Sudan', lang: 'English / Arabic' },
    { channelId: 'UCz9FeninztesUBKUDajuDmA', name: 'Eye Radio South Sudan 98.6 FM', domain: 'video', sub: 'South Sudan Broadcasts', region: 'south_sudan', country: 'South Sudan', lang: 'English / Arabic' },
    { channelId: 'UCLWsO68wWdCEuKt-rJI4O9w', name: 'South Sudan Music Official', domain: 'music', sub: 'South Sudanese & East African Music', region: 'south_sudan', country: 'South Sudan', lang: 'English / Juba Arabic' },
    // African Official TV
    { channelId: 'UC1_E8NeF5QHY2dtdLRBCCLA', name: 'Africanews Official', domain: 'tv', sub: 'African Official TV', region: 'africa', country: 'Pan-African', lang: 'English / French' },
    { channelId: 'UCc7N_foXM1R7SDHbS3iackQ', name: 'KBC Channel 1 Kenya', domain: 'tv', sub: 'African Official TV', region: 'africa', country: 'Kenya', lang: 'English / Swahili' },
    { channelId: 'UCwga1dPCqBddbtq5KYRii2g', name: 'NTV Uganda', domain: 'tv', sub: 'African Official TV', region: 'africa', country: 'Uganda', lang: 'English / Luganda' },
    { channelId: 'UClLuu9p9zMmE4TDg8s2E2cQ', name: 'Citizen TV Kenya', domain: 'tv', sub: 'African Official TV', region: 'africa', country: 'Kenya', lang: 'English / Swahili' },
    // Arabic Official TV
    { channelId: 'UCfiwzLy-8yKzIbsmZTzxDgw', name: 'Al Jazeera Arabic', domain: 'tv', sub: 'Arabic Official TV', region: 'arabic', country: 'Qatar', lang: 'Arabic' },
    { channelId: 'UCahpxixMCwoANAftn6IxkTg', name: 'Al Arabiya', domain: 'tv', sub: 'Arabic Official TV', region: 'arabic', country: 'Saudi Arabia', lang: 'Arabic' },
    { channelId: 'UCdTyuXgmJkG_O8_75eqej-w', name: 'France 24 Arabic', domain: 'tv', sub: 'Arabic Official TV', region: 'arabic', country: 'France', lang: 'Arabic' },
    { channelId: 'UCelk6aHijZq-GJBBB9YpReA', name: 'BBC News Arabic', domain: 'tv', sub: 'Arabic Official TV', region: 'arabic', country: 'United Kingdom', lang: 'Arabic' },
    // Kids TV & Family Animation
    { channelId: 'UCrNnk0wFBnCS1awGjq_ijGQ', name: 'PBS KIDS Official', domain: 'tv', sub: 'Kids & Animation TV', region: 'north_america', country: 'United States', lang: 'English' },
    { channelId: 'UC12YWO1LML5RFbf7dPvfJWA', name: 'MBC3 Kids Official', domain: 'tv', sub: 'Kids & Animation TV', region: 'arabic', country: 'Saudi Arabia', lang: 'Arabic' },
    { channelId: 'UCnZb9HlBtKG0xxhLj8IcrhA', name: 'Spacetoon Official', domain: 'tv', sub: 'Kids & Animation TV', region: 'arabic', country: 'United Arab Emirates', lang: 'Arabic' },
    { channelId: 'UCbCmjCuTUZos6Inko4u57UQ', name: 'CoComelon Nursery Rhymes', domain: 'video', sub: 'Kids & Family', region: 'international', country: 'United States', lang: 'English' },
    // Official Sports & Football Broadcasters
    { channelId: 'UCxHhmPOEt4Gv5yRnCJCv2IQ', name: 'CAF TV Official', domain: 'football', sub: 'Official Sports Broadcaster', region: 'africa', country: 'Pan-African', lang: 'English / French' },
    { channelId: 'UCJUCcJUeh0Cz2xyKwkw5Q1w', name: 'beIN SPORTS Official', domain: 'football', sub: 'Official Sports Broadcaster', region: 'arabic', country: 'Qatar', lang: 'Arabic / English' },
    { channelId: 'UCG5qGWdu8nIRZqJ_GgDwQ-w', name: 'Premier League Official', domain: 'football', sub: 'Official Sports Broadcaster', region: 'europe', country: 'United Kingdom', lang: 'English' },
    { channelId: 'UCTv-XvfzLX3i4IGWAm4sbmA', name: 'LALIGA Official', domain: 'football', sub: 'Official Sports Broadcaster', region: 'europe', country: 'Spain', lang: 'Spanish / English' },
    { channelId: 'UCpcTrCXblq78GZrTUTLWeBw', name: 'FIFA Official', domain: 'football', sub: 'Official Sports Broadcaster', region: 'international', country: 'International', lang: 'Multilingual' },
    { channelId: 'UCWJ2lWNubArHWmf3FIHbfcQ', name: 'NBA Official', domain: 'sports', sub: 'Official Sports Broadcaster', region: 'north_america', country: 'United States', lang: 'English' },
    { channelId: 'UCTl3QQTvqHFjurroKxexy2Q', name: 'Olympics Official', domain: 'sports', sub: 'Official Sports Broadcaster', region: 'international', country: 'International', lang: 'Multilingual' },
    // Global News, Science & Open Cinema
    { channelId: 'UCNye-wNBqNL5ZzHSJj3l8Bg', name: 'Al Jazeera English', domain: 'video', sub: 'News & Documentaries', region: 'arabic', country: 'Qatar', lang: 'English' },
    { channelId: 'UC16niRr50-MSBwiO3YDb3RA', name: 'BBC News Official', domain: 'video', sub: 'News & Documentaries', region: 'europe', country: 'United Kingdom', lang: 'English' },
    { channelId: 'UCknLrEdhRCp1aegoMqRaCZg', name: 'DW News Official', domain: 'tv', sub: 'European Official TV', region: 'europe', country: 'Germany', lang: 'English' },
    { channelId: 'UCQfwfsi5VrQ8yKZ-UWmAEFg', name: 'France 24 English', domain: 'video', sub: 'News & Documentaries', region: 'europe', country: 'France', lang: 'English' },
    { channelId: 'UCLA_DiR1FfKNvjuUpBHmylQ', name: 'NASA Official', domain: 'tech', sub: 'Space & Science Video', region: 'international', country: 'United States', lang: 'English' },
    { channelId: 'UCz75RVbH8q2jdBJ4SnwuZZQ', name: 'Blender Studio', domain: 'movie', sub: 'Open Animation Cinema', region: 'europe', country: 'Netherlands', lang: 'English' },
  ];

  const ytKey = getResolvedProviderKey(db, 'youtube-rss', 'YOUTUBE_API_KEY');
  const out: UpsertUniverseCandidate[] = [];

  if (ytKey) {
    try {
      interface YtSearchItem {
        id: { videoId?: string };
        snippet: { title: string; description: string; channelTitle: string; publishedAt: string; thumbnails?: { medium?: { url?: string } } };
      }
      const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=10&q=${encodeURIComponent('Africa Music Football Tech')}&key=${encodeURIComponent(ytKey)}`;
      const data = await safeFetchJson<{ items?: YtSearchItem[] }>(url, { timeoutMs: 6000 });
      for (const item of data.items || []) {
        const vid = item.id?.videoId;
        if (!vid) continue;
        out.push({
          externalId: `yt-${vid}`,
          domain: 'video',
          subCategory: 'YouTube Official Video',
          title: item.snippet.title,
          titleAr: item.snippet.title,
          summary: item.snippet.description.slice(0, 240),
          summaryAr: item.snippet.description.slice(0, 240),
          region: 'international',
          country: 'International',
          countryAr: 'دولي',
          language: 'Multilingual',
          creatorOrPublisher: item.snippet.channelTitle,
          sourceProvider: 'YouTube Data API v3',
          sourceUrl: `https://www.youtube.com/watch?v=${vid}`,
          playbackUrl: `https://www.youtube.com/watch?v=${vid}`,
          youtubeId: vid,
          playbackKind: 'youtube',
          isPlayable: true,
          isLive: false,
          streamHealth: 'verified',
          thumbnailUrl: item.snippet.thumbnails?.medium?.url || '',
          publishedAt: item.snippet.publishedAt,
          eventDate: '',
          locationText: 'YouTube',
          watchProviders: ['YouTube Official Embed'],
          metricLabel: 'YouTube API',
          metricValue: null,
          isTrending: true,
          isFeatured: false,
          isApproved: true,
          isActive: true,
        });
      }
    } catch {
      // gracefully fall through to RSS feeds
    }
  }

  const settled: PromiseSettledResult<{ c: (typeof channels)[number]; entries: ReturnType<typeof parseRssOrAtomXml> }>[] = [];
  for (let i = 0; i < channels.length; i += 7) {
    const chunk = channels.slice(i, i + 7);
    const res = await Promise.allSettled(
      chunk.map(async (c) => {
        const xml = await safeFetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${c.channelId}`, { timeoutMs: 7000 });
        return { c, entries: parseRssOrAtomXml(xml, 4) };
      }),
    );
    settled.push(...res);
  }

  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const { c, entries } = res.value;
    for (const e of entries) {
      if (!e.youtubeId) continue;
      // YouTube RSS feeds return uploaded VOD videos/shorts/news clips, not 24/7 live TV channels.
      const resolvedDomain = c.domain === 'tv' ? 'video' : c.domain;
      out.push({
        externalId: `ytrss-${e.youtubeId}`,
        domain: resolvedDomain,
        subCategory: c.domain === 'tv' ? 'Broadcast Clips & Reports' : c.sub,
        title: e.title,
        titleAr: e.title,
        summary: e.summary || `${c.name} official YouTube video.`,
        summaryAr: e.summary || c.name,
        region: c.region,
        country: c.country,
        countryAr: c.country,
        language: c.lang,
        creatorOrPublisher: c.name,
        sourceProvider: 'YouTube Official Channel Feed',
        sourceUrl: e.link,
        playbackUrl: e.link,
        youtubeId: e.youtubeId,
        playbackKind: 'youtube',
        isPlayable: true,
        isLive: false,
        streamHealth: 'verified',
        thumbnailUrl: e.thumbnailUrl || `https://i.ytimg.com/vi/${e.youtubeId}/hqdefault.jpg`,
        publishedAt: e.publishedAt,
        eventDate: '',
        locationText: c.country,
        watchProviders: ['YouTube Embedded Player'],
        metricLabel: 'Official YouTube Channel',
        metricValue: null,
        isTrending: c.region === 'south_sudan' || c.domain === 'tv' || c.domain === 'football',
        isFeatured: c.region === 'south_sudan',
        isApproved: true,
        isActive: true,
      });
    }
  }
  return out;
}

async function syncTechScienceFeeds(): Promise<UpsertUniverseCandidate[]> {
  const feeds = [
    { url: 'https://www.nasa.gov/rss/dyn/breaking_news.rss', sub: 'Space Exploration & Satellites', pub: 'NASA Breaking News', country: 'United States' },
    { url: 'https://news.mit.edu/rss/topic/artificial-intelligence2', sub: 'Artificial Intelligence & Robotics', pub: 'MIT News AI', country: 'United States' },
    { url: 'https://spectrum.ieee.org/feeds/feed.rss', sub: 'Engineering, Robots & Electronics', pub: 'IEEE Spectrum', country: 'International' },
  ];
  const settled = await Promise.allSettled(
    feeds.map(async (f) => {
      const xml = await safeFetchText(f.url, { timeoutMs: 6000 });
      return { f, entries: parseRssOrAtomXml(xml, 8) };
    }),
  );

  const out: UpsertUniverseCandidate[] = [];
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const { f, entries } = res.value;
    for (const e of entries) {
      out.push({
        externalId: `tech-${crypto.createHash('sha1').update(e.link).digest('hex').slice(0, 12)}`,
        domain: 'tech',
        subCategory: f.sub,
        title: e.title,
        titleAr: e.title,
        summary: e.summary || `${f.pub} technical publication.`,
        summaryAr: e.summary || f.pub,
        region: 'international',
        country: f.country,
        countryAr: f.country,
        language: 'English',
        creatorOrPublisher: f.pub,
        sourceProvider: f.pub,
        sourceUrl: e.link,
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: e.thumbnailUrl,
        publishedAt: new Date(e.publishedAt).toString() === 'Invalid Date' ? new Date().toISOString() : new Date(e.publishedAt).toISOString(),
        eventDate: '',
        locationText: f.country,
        watchProviders: [f.pub],
        metricLabel: 'Research Publication',
        metricValue: null,
        isTrending: true,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      });
    }
  }
  return out;
}

async function syncOptionalTmdb(db: DatabaseSync): Promise<UpsertUniverseCandidate[]> {
  const apiKey = getResolvedProviderKey(db, 'tmdb', 'TMDB_API_KEY');
  if (!apiKey) return [];
  interface TmdbMovie {
    id: number;
    title: string;
    overview: string;
    release_date: string;
    poster_path?: string | null;
    popularity?: number;
    original_language?: string;
  }
  const data = await safeFetchJson<{ results?: TmdbMovie[] }>(
    `https://api.themoviedb.org/3/trending/movie/week?api_key=${encodeURIComponent(apiKey)}`,
    { timeoutMs: 6500 },
  );
  const now = new Date().toISOString();
  return (data.results || []).slice(0, 20).map((m) => ({
    externalId: `tmdb-${m.id}`,
    domain: 'movie',
    subCategory: 'TMDB Global Trending',
    title: m.title,
    titleAr: m.title,
    summary: m.overview || 'Indexed via TMDB Official Catalogue.',
    summaryAr: m.overview || 'مدرج عبر TMDB.',
    region: m.original_language === 'ar' ? 'arabic' : m.original_language === 'hi' ? 'asia' : 'international',
    country: 'International',
    countryAr: 'دولي',
    language: m.original_language || 'English',
    creatorOrPublisher: 'TMDB',
    sourceProvider: 'TMDB Catalogue',
    sourceUrl: `https://www.themoviedb.org/movie/${m.id}`,
    playbackUrl: '',
    youtubeId: '',
    playbackKind: 'external',
    isPlayable: false,
    isLive: false,
    streamHealth: 'external_only',
    thumbnailUrl: m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : '',
    publishedAt: m.release_date ? `${m.release_date}T00:00:00Z` : now,
    eventDate: '',
    locationText: 'Worldwide Theatres & Streaming',
    watchProviders: ['TMDB Watch Guide'],
    metricLabel: 'TMDB Popularity',
    metricValue: m.popularity ? Math.round(m.popularity) : null,
    isTrending: true,
    isFeatured: false,
    isApproved: true,
    isActive: true,
  }));
}

async function syncOptionalFootballData(db: DatabaseSync): Promise<SportsFixture[]> {
  const apiKey = getResolvedProviderKey(db, 'football-data', 'FOOTBALL_DATA_API_KEY');
  if (!apiKey) return [];
  interface FdMatch {
    id: number;
    utcDate: string;
    status: string;
    competition?: { name?: string };
    homeTeam?: { name?: string };
    awayTeam?: { name?: string };
    score?: { fullTime?: { home?: number | null; away?: number | null } };
  }
  const data = await safeFetchJson<{ matches?: FdMatch[] }>(
    'https://api.football-data.org/v4/matches',
    { timeoutMs: 6500, headers: { 'X-Auth-Token': apiKey } },
  );
  const now = new Date().toISOString();
  return (data.matches || []).slice(0, 25).map((m) => {
    const status: SportsFixture['status'] =
      m.status === 'IN_PLAY' || m.status === 'PAUSED'
        ? 'live'
        : m.status === 'FINISHED'
          ? 'finished'
          : 'scheduled';
    return {
      id: `fix-fd-${m.id}`,
      externalId: `fd-${m.id}`,
      sport: 'football',
      leagueSlug: 'football-data',
      leagueName: m.competition?.name || 'Football Competition',
      region: 'international',
      country: 'International',
      homeTeam: m.homeTeam?.name || 'Home',
      awayTeam: m.awayTeam?.name || 'Away',
      homeScore: m.score?.fullTime?.home != null ? String(m.score.fullTime.home) : '-',
      awayScore: m.score?.fullTime?.away != null ? String(m.score.fullTime.away) : '-',
      status,
      statusDetail: m.status,
      kickoffAt: m.utcDate || now,
      venue: '',
      broadcasterName: 'Licensed Rights Holder',
      broadcasterUrl: 'https://www.football-data.org/',
      isStreamAvailable: false,
      sourceProvider: 'Football-Data.org',
      updatedAt: now,
    };
  });
}

async function syncOptionalSpotify(db: DatabaseSync): Promise<UpsertUniverseCandidate[]> {
  const clientId = getResolvedProviderKey(db, 'spotify-catalogue', 'SPOTIFY_CLIENT_ID');
  const clientSecret = getResolvedProviderKey(db, 'spotify-catalogue', 'SPOTIFY_CLIENT_SECRET');
  if (!clientId || !clientSecret) return [];

  const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!tokenRes.ok) throw new Error(`Spotify token HTTP ${tokenRes.status}`);
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) return [];

  interface SpTrack {
    id: string;
    name: string;
    preview_url?: string | null;
    external_urls?: { spotify?: string };
    artists?: { name: string }[];
    album?: { images?: { url: string }[]; release_date?: string };
    popularity?: number;
  }
  const searchData = await safeFetchJson<{ tracks?: { items?: SpTrack[] } }>(
    'https://api.spotify.com/v1/search?q=African%20Music%20East%20Africa&type=track&limit=15',
    { headers: { Authorization: `Bearer ${tokenJson.access_token}` } },
  );
  const now = new Date().toISOString();
  return (searchData.tracks?.items || []).map((t) => ({
    externalId: `sp-${t.id}`,
    domain: 'music',
    subCategory: 'Spotify Authorized Track',
    title: `${t.name} — ${t.artists?.map((a) => a.name).join(', ') || 'Artist'}`,
    titleAr: `${t.name} — ${t.artists?.map((a) => a.name).join(', ') || 'Artist'}`,
    summary: `Spotify licensed track metadata${t.preview_url ? ' with playable 30s audio preview.' : ' (open on Spotify).'}`,
    summaryAr: 'مسار موسيقي من سبوتيفاي.',
    region: 'africa',
    country: 'Pan-African',
    countryAr: 'عموم أفريقيا',
    language: 'Multilingual',
    creatorOrPublisher: t.artists?.[0]?.name || 'Spotify',
    sourceProvider: 'Spotify Web API',
    sourceUrl: t.external_urls?.spotify || 'https://open.spotify.com/',
    playbackUrl: t.preview_url || '',
    youtubeId: '',
    playbackKind: t.preview_url ? 'audio' : 'external',
    isPlayable: Boolean(t.preview_url),
    isLive: false,
    streamHealth: t.preview_url ? 'verified' : 'external_only',
    thumbnailUrl: t.album?.images?.[0]?.url || '',
    publishedAt: t.album?.release_date ? `${t.album.release_date}` : now,
    eventDate: '',
    locationText: 'Global',
    watchProviders: ['Spotify Official'],
    metricLabel: 'Spotify Popularity',
    metricValue: t.popularity ?? null,
    isTrending: (t.popularity ?? 0) >= 60,
    isFeatured: false,
    isApproved: true,
    isActive: true,
  }));
}

export async function runProviderSync(
  db: DatabaseSync,
  slug: string,
): Promise<{ ok: boolean; slug: string; inserted: number; updated: number; error?: string }> {
  const prov = db.prepare('SELECT * FROM providers WHERE slug = ?').get(slug) as Record<string, unknown> | undefined;
  if (!prov) {
    return { ok: false, slug, inserted: 0, updated: 0, error: 'Unknown provider' };
  }
  const requiresKey = Boolean(prov.requires_key);
  const keyEnvVars = JSON.parse(String(prov.key_env_vars_json || '[]')) as string[];
  const missingKey = requiresKey && keyEnvVars.some((k) => !getResolvedProviderKey(db, slug, k));

  if (missingKey) {
    db.prepare("UPDATE providers SET status = 'awaiting_key', last_error = ? WHERE slug = ?").run(
      `Missing credentials: ${keyEnvVars.join(', ')}`,
      slug,
    );
    return { ok: false, slug, inserted: 0, updated: 0, error: `Awaiting API credentials (${keyEnvVars.join(', ')})` };
  }

  const startedAt = new Date().toISOString();
  try {
    let candidates: UpsertUniverseCandidate[] = [];
    let fixtures: SportsFixture[] = [];
    let standings: SportsStanding[] = [];

    switch (slug) {
      case 'radio-browser':
        candidates = await syncRadioBrowser();
        break;
      case 'iptv-org-tv':
        candidates = await syncIptvOrgDirectory();
        break;
      case 'global-news-rss':
        candidates = await syncNewsRssFeeds();
        break;
      case 'gdelt-doc':
        candidates = await syncGdeltGlobalIndex();
        break;
      case 'espn-sports': {
        const res = await syncEspnSportsAndFootball();
        fixtures = res.fixtures;
        standings = res.standings;
        candidates = res.items;
        break;
      }
      case 'thesportsdb': {
        const res = await syncTheSportsDb();
        fixtures = res.fixtures;
        candidates = res.items;
        break;
      }
      case 'itunes-discovery':
        candidates = await syncItunesCatalogue();
        break;
      case 'archive-cinema':
        candidates = await syncArchiveCinema();
        break;
      case 'tvmaze-series':
        candidates = await syncTvMazeSeries();
        break;
      case 'youtube-rss':
        candidates = await syncYouTubeOfficialFeeds(db);
        break;
      case 'tech-science-feeds':
        candidates = await syncTechScienceFeeds();
        break;
      case 'tmdb':
        candidates = await syncOptionalTmdb(db);
        break;
      case 'football-data':
        fixtures = await syncOptionalFootballData(db);
        break;
      case 'spotify-catalogue':
        candidates = await syncOptionalSpotify(db);
        break;
      default:
        throw new Error(`No adapter implemented for ${slug}`);
    }

    const stats = upsertUniverseBatch(db, candidates);
    const fixCount = fixtures.length > 0 ? upsertSportsFixtures(db, fixtures) : 0;
    const stdCount = standings.length > 0 ? upsertSportsStandings(db, standings) : 0;
    const finishedAt = new Date().toISOString();

    db.prepare(`
      UPDATE providers
      SET status = 'connected',
          last_sync_at = ?,
          last_error = NULL,
          retry_count = 0,
          items_indexed = items_indexed + ?,
          quota_used = quota_used + 1
      WHERE slug = ?
    `).run(finishedAt, stats.inserted + fixCount + stdCount, slug);

    db.prepare(`
      INSERT INTO sync_logs (id, provider_slug, started_at, finished_at, status, fetched_count, inserted_count, updated_count, deduped_count, error_message)
      VALUES (?, ?, ?, ?, 'ok', ?, ?, ?, ?, '')
    `).run(`syn-${crypto.randomUUID()}`, slug, startedAt, finishedAt, candidates.length + fixtures.length + standings.length, stats.inserted + fixCount + stdCount, stats.updated, stats.deduped);

    return { ok: true, slug, inserted: stats.inserted + fixCount + stdCount, updated: stats.updated };
  } catch (err) {
    const finishedAt = new Date().toISOString();
    const message = err instanceof Error ? err.message : 'Sync failed';
    db.prepare(`
      UPDATE providers
      SET status = 'degraded',
          last_sync_at = ?,
          last_error = ?,
          retry_count = retry_count + 1
      WHERE slug = ?
    `).run(finishedAt, message, slug);

    db.prepare(`
      INSERT INTO sync_logs (id, provider_slug, started_at, finished_at, status, fetched_count, inserted_count, updated_count, deduped_count, error_message)
      VALUES (?, ?, ?, ?, 'error', 0, 0, 0, 0, ?)
    `).run(`syn-${crypto.randomUUID()}`, slug, startedAt, finishedAt, message);

    return { ok: false, slug, inserted: 0, updated: 0, error: message };
  }
}

export async function runAllEnabledProvidersSync(db: DatabaseSync): Promise<{
  results: { ok: boolean; slug: string; inserted: number; updated: number; error?: string }[];
}> {
  const rows = db
    .prepare('SELECT slug FROM providers WHERE is_enabled = 1 AND is_approved = 1')
    .all() as { slug: string }[];
  const results: { ok: boolean; slug: string; inserted: number; updated: number; error?: string }[] = [];
  for (let i = 0; i < rows.length; i += 3) {
    const chunk = rows.slice(i, i + 3);
    const chunkRes = await Promise.all(chunk.map((r) => runProviderSync(db, r.slug)));
    results.push(...chunkRes);
  }
  return { results };
}

export async function runStreamHealthBatch(db: DatabaseSync, limit = 25): Promise<{
  checked: number;
  verified: number;
  intermittent: number;
  failed: number;
}> {
  const rows = db
    .prepare(`
      SELECT id, playback_url, playback_kind
      FROM universe_items
      WHERE is_playable = 1 AND playback_url != '' AND playback_kind IN ('hls', 'audio', 'mp4')
      ORDER BY COALESCE(last_checked_at, '') ASC
      LIMIT ?
    `)
    .all(limit) as { id: string; playback_url: string; playback_kind: string }[];

  let verified = 0;
  let intermittent = 0;
  let failed = 0;
  const now = new Date().toISOString();

  await Promise.all(
    rows.map(async (row) => {
      let nextHealth: 'verified' | 'intermittent' | 'failed' = 'failed';
      let reason = 'Unreachable stream URL';

      if (isSafeHttpUrl(row.playback_url)) {
        const parsed = new URL(row.playback_url);
        if (!isBlockedHost(parsed.hostname)) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          try {
            let resp = await fetch(row.playback_url, {
              method: 'HEAD',
              signal: controller.signal,
            });
            if (resp.status === 405 || resp.status === 403 || !resp.ok) {
              const getController = new AbortController();
              const getTimer = setTimeout(() => getController.abort(), 5000);
              try {
                resp = await fetch(row.playback_url, {
                  method: 'GET',
                  headers: { Range: 'bytes=0-1024' },
                  signal: getController.signal,
                });
                if (resp.body) {
                  resp.body.cancel().catch(() => {});
                }
              } finally {
                clearTimeout(getTimer);
              }
            }

            const ctype = (resp.headers.get('content-type') || '').toLowerCase();
            const validMediaType =
              !ctype ||
              ctype.includes('audio') ||
              ctype.includes('video') ||
              ctype.includes('mpegurl') ||
              ctype.includes('octet-stream') ||
              ctype.includes('mp4') ||
              ctype.includes('aac') ||
              ctype.includes('ogg');

            if ((resp.ok || resp.status === 206) && validMediaType) {
              nextHealth = 'verified';
              reason = '';
            } else if (resp.status === 429 || resp.status >= 500) {
              nextHealth = 'intermittent';
              reason = `HTTP ${resp.status} (temporary upstream overload)`;
            } else {
              nextHealth = 'failed';
              reason = `HTTP ${resp.status}${ctype ? ` (${ctype})` : ''}`;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Network error';
            if (msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout')) {
              nextHealth = 'intermittent';
              reason = 'Stream timed out (5s threshold)';
            } else {
              nextHealth = 'failed';
              reason = msg.slice(0, 160);
            }
          } finally {
            clearTimeout(timer);
          }
        }
      }

      if (nextHealth === 'verified') {
        verified++;
        db.prepare(
          "UPDATE universe_items SET stream_health = 'verified', is_playable = 1, failure_reason = '', last_checked_at = ? WHERE id = ?",
        ).run(now, row.id);
      } else if (nextHealth === 'intermittent') {
        intermittent++;
        db.prepare(
          "UPDATE universe_items SET stream_health = 'intermittent', is_playable = 1, failure_reason = ?, last_checked_at = ? WHERE id = ?",
        ).run(reason, now, row.id);
      } else {
        failed++;
        db.prepare(
          "UPDATE universe_items SET stream_health = 'failed', is_playable = 0, failure_reason = ?, last_checked_at = ? WHERE id = ?",
        ).run(reason, now, row.id);
      }
    }),
  );

  return { checked: rows.length, verified, intermittent, failed };
}

export function mapUniverseRow(r: Record<string, unknown>): UniverseItem {
  let watchProviders: string[] = [];
  try {
    watchProviders = JSON.parse(String(r.watch_providers_json || '[]')) as string[];
  } catch {
    watchProviders = [];
  }
  let genres: string[] = [];
  try {
    genres = JSON.parse(String(r.genres_json || '[]')) as string[];
  } catch {
    genres = [];
  }
  const playbackKind = String(r.playback_kind || 'external') as UniverseItem['playbackKind'];
  const isPlayable = Boolean(r.is_playable);
  const streamHealth = String(r.stream_health || 'external_only') as UniverseItem['streamHealth'];
  const playbackUrl = String(r.playback_url || '');
  const youtubeId = String(r.youtube_id || '');
  const sourceProvider = String(r.source_provider || '');
  const domain = String(r.domain) as UniverseDomain;
  const subCategory = String(r.sub_category || '');
  const title = String(r.title);
  const publishedAt = String(r.published_at);

  const fallbackCls =
    !r.media_type || !r.content_format || genres.length === 0
      ? classifyUniverseItem({
          domain,
          externalId: String(r.external_id || ''),
          subCategory,
          sourceProvider,
          playbackKind,
          playbackUrl,
          title,
          publishedAt,
          isLive: Boolean(r.is_live),
        })
      : null;

  return {
    id: String(r.id),
    externalId: String(r.external_id || ''),
    dedupHash: String(r.dedup_hash),
    domain,
    mediaType: (r.media_type ? String(r.media_type) : fallbackCls?.mediaType) as UniverseItem['mediaType'],
    contentFormat: (r.content_format ? String(r.content_format) : fallbackCls?.contentFormat) as UniverseItem['contentFormat'],
    genres: genres.length > 0 ? genres : fallbackCls?.genres || [],
    releaseYear: r.release_year !== null && r.release_year !== undefined ? Number(r.release_year) : fallbackCls?.releaseYear ?? null,
    ageRating: String(r.age_rating || fallbackCls?.ageRating || 'All Audiences'),
    castOrDirector: String(r.cast_or_director || ''),
    subCategory,
    title,
    titleAr: String(r.title_ar || r.title),
    summary: String(r.summary || ''),
    summaryAr: String(r.summary_ar || r.summary || ''),
    region: String(r.region) as MediaRegion,
    country: String(r.country || 'International'),
    countryAr: String(r.country_ar || r.country || 'International'),
    language: String(r.language || 'English'),
    creatorOrPublisher: String(r.creator_or_publisher || ''),
    sourceProvider,
    sourceUrl: String(r.source_url || ''),
    playbackUrl,
    youtubeId,
    playbackKind,
    isPlayable,
    isLive: Boolean(r.is_live),
    streamHealth,
    auditStatus: (r.audit_status
      ? (String(r.audit_status) as MediaAuditStatus)
      : deriveAuditStatus({
          streamHealth,
          playbackKind,
          playbackUrl,
          sourceUrl: String(r.source_url || ''),
          embedAllowed: r.embed_allowed === undefined || r.embed_allowed === null ? true : Boolean(r.embed_allowed),
          lastVerifiedAt: r.last_verified_at ? String(r.last_verified_at) : null,
          failureReason: String(r.failure_reason || ''),
          duplicateOfId: String(r.duplicate_of_id || ''),
          officialWebsiteStatus: String(r.official_website_status || 'untested'),
        })) as MediaAuditStatus,
    responseTimeMs: r.response_time_ms === null || r.response_time_ms === undefined ? null : Number(r.response_time_ms),
    startupTimeMs: r.startup_time_ms === null || r.startup_time_ms === undefined ? null : Number(r.startup_time_ms),
    interruptionCount: Number(r.interruption_count || 0),
    embedAllowed: r.embed_allowed === undefined || r.embed_allowed === null ? true : Boolean(r.embed_allowed),
    faultLayer: String(r.fault_layer || '') as FaultLayer,
    consecutiveFailures: Number(r.consecutive_failures || 0),
    lastCheckedAt: r.last_checked_at ? String(r.last_checked_at) : null,
    lastVerifiedAt: r.last_verified_at ? String(r.last_verified_at) : null,
    duplicateOfId: String(r.duplicate_of_id || ''),
    officialWebsiteStatus: String(r.official_website_status || 'untested'),
    failureReason: String(r.failure_reason || ''),
    alternativeStreamUrl: String(r.alternative_stream_url || ''),
    subtitlesUrl: String(r.subtitles_url || ''),
    isDownloadable: Boolean(r.is_downloadable),
    permissionStatus: derivePermissionStatus({
      playbackKind,
      isPlayable,
      streamHealth,
      streamUrl: playbackUrl,
      youtubeId,
      watchProviders,
      providerName: sourceProvider,
    }),
    thumbnailUrl: String(r.thumbnail_url || ''),
    publishedAt,
    eventDate: String(r.event_date || ''),
    locationText: String(r.location_text || ''),
    watchProviders,
    metricLabel: String(r.metric_label || ''),
    metricValue: r.metric_value === null || r.metric_value === undefined ? null : Number(r.metric_value),
    isTrending: Boolean(r.is_trending),
    isFeatured: Boolean(r.is_featured),
    isApproved: Boolean(r.is_approved),
    isActive: Boolean(r.is_active),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function queryUniverseItems(
  db: DatabaseSync,
  params: {
    q?: string;
    domain?: string;
    domains?: string[];
    mediaType?: string;
    contentFormat?: string;
    kidsOnly?: boolean;
    comedyOnly?: boolean;
    youtubeOnly?: boolean;
    smartTvOnly?: boolean;
    genre?: string;
    subCategory?: string;
    region?: string;
    country?: string;
    language?: string;
    playbackKind?: string;
    auditStatus?: string;
    playableOnly?: boolean;
    liveOnly?: boolean;
    trendingOnly?: boolean;
    sort?: 'recent' | 'trending' | 'title';
    page?: number;
    limit?: number;
  },
): PaginatedUniverseResponse {
  const baseWhere: string[] = ['is_active = 1', 'is_approved = 1'];
  const baseArgs: (string | number)[] = [];

  if (params.domain && params.domain !== 'all') {
    baseWhere.push('domain = ?');
    baseArgs.push(params.domain);
  }
  if (params.domains && params.domains.length > 0) {
    baseWhere.push(`domain IN (${params.domains.map(() => '?').join(',')})`);
    baseArgs.push(...params.domains);
  }
  if (params.mediaType && params.mediaType !== 'all') {
    baseWhere.push('media_type = ?');
    baseArgs.push(params.mediaType);
  }
  if (params.contentFormat && params.contentFormat !== 'all') {
    baseWhere.push('content_format = ?');
    baseArgs.push(params.contentFormat);
  }
  if (params.kidsOnly) {
    baseWhere.push("(media_type = 'KIDS_CONTENT' OR LOWER(sub_category) LIKE '%kids%' OR LOWER(sub_category) LIKE '%animation%' OR LOWER(genres_json) LIKE '%kids%')");
  }
  if (params.comedyOnly) {
    baseWhere.push("(LOWER(sub_category) LIKE '%comedy%' OR LOWER(genres_json) LIKE '%comedy%' OR LOWER(title) LIKE '%comedy%' OR LOWER(summary) LIKE '%comedy%')");
  }
  if (params.youtubeOnly) {
    baseWhere.push("playback_kind = 'youtube'");
  }
  if (params.smartTvOnly) {
    baseWhere.push(
      "(LOWER(sub_category) LIKE '%streaming%' OR LOWER(sub_category) LIKE '%smart tv%' OR LOWER(sub_category) LIKE '%bein%' OR LOWER(sub_category) LIKE '%shahid%' OR LOWER(sub_category) LIKE '%tod%' OR LOWER(watch_providers_json) LIKE '%smart tv%' OR (domain IN ('tv','movie','series','sports','football') AND playback_kind = 'external' AND (LOWER(source_provider) LIKE '%bein%' OR LOWER(source_provider) LIKE '%shahid%' OR LOWER(source_provider) LIKE '%tod%' OR LOWER(source_provider) LIKE '%netflix%' OR LOWER(source_provider) LIKE '%disney%' OR LOWER(source_provider) LIKE '%prime%' OR LOWER(source_provider) LIKE '%hulu%' OR LOWER(source_provider) LIKE '%apple tv%' OR LOWER(title) LIKE '%shahid%' OR LOWER(title) LIKE '%bein%' OR LOWER(title) LIKE '%tod%' OR LOWER(title) LIKE '%netflix%')))",
    );
  }
  if (params.genre && params.genre !== 'all') {
    baseWhere.push('(LOWER(genres_json) LIKE ? OR LOWER(sub_category) LIKE ?)');
    const g = `%${params.genre.toLowerCase()}%`;
    baseArgs.push(g, g);
  }
  if (params.subCategory) {
    baseWhere.push('LOWER(sub_category) LIKE ?');
    baseArgs.push(`%${params.subCategory.toLowerCase()}%`);
  }
  if (params.region && params.region !== 'all') {
    baseWhere.push('region = ?');
    baseArgs.push(params.region);
  }
  if (params.country) {
    baseWhere.push('LOWER(country) LIKE ?');
    baseArgs.push(`%${params.country.toLowerCase()}%`);
  }
  if (params.language && params.language !== 'all') {
    baseWhere.push('LOWER(language) LIKE ?');
    baseArgs.push(`%${params.language.toLowerCase()}%`);
  }
  if (params.playbackKind && params.playbackKind !== 'all') {
    baseWhere.push('playback_kind = ?');
    baseArgs.push(params.playbackKind);
  }
  if (params.auditStatus && params.auditStatus !== 'all') {
    baseWhere.push('audit_status = ?');
    baseArgs.push(params.auditStatus);
  }
  if (params.playableOnly) {
    baseWhere.push('is_playable = 1');
  }
  if (params.liveOnly) {
    baseWhere.push('is_live = 1');
  }
  if (params.trendingOnly) {
    baseWhere.push('is_trending = 1');
  }

  const where = [...baseWhere];
  const args = [...baseArgs];
  const trimmedQ = (params.q || '').trim();
  if (trimmedQ) {
    const like = `%${trimmedQ.toLowerCase()}%`;
    where.push(
      '(LOWER(title) LIKE ? OR LOWER(title_ar) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(country) LIKE ? OR LOWER(creator_or_publisher) LIKE ? OR LOWER(sub_category) LIKE ? OR LOWER(source_provider) LIKE ?)',
    );
    args.push(like, like, like, like, like, like, like);
  }

  const baseWhereSql = baseWhere.join(' AND ');
  const whereSql = where.join(' AND ');
  let total = (db.prepare(`SELECT COUNT(*) AS cnt FROM universe_items WHERE ${whereSql}`).get(...args) as { cnt: number }).cnt;

  const limit = Math.min(Math.max(Number(params.limit || 24), 1), 60);
  // Prioritize verified & directly playable ONE JUNUBI entries ahead of external paid portals (e.g., Shahid/beIN)
  let orderBy =
    "CASE WHEN audit_status = 'VERIFIED_WORKING' THEN 0 WHEN is_playable = 1 AND playback_kind != 'external' AND audit_status != 'DUPLICATE' THEN 1 WHEN audit_status = 'OFFICIAL_WEBSITE_AVAILABLE' THEN 2 WHEN audit_status = 'DUPLICATE' THEN 6 WHEN audit_status = 'EXTERNAL_PLAYER_REQUIRED' THEN 4 ELSE 3 END ASC, published_at DESC, is_featured DESC";
  if (params.sort === 'trending') {
    orderBy =
      "CASE WHEN audit_status = 'DUPLICATE' THEN 1 ELSE 0 END ASC, CASE WHEN is_playable = 1 AND playback_kind != 'external' THEN 0 ELSE 1 END ASC, is_trending DESC, COALESCE(metric_value, 0) DESC, published_at DESC";
  } else if (params.sort === 'title') {
    orderBy = "CASE WHEN audit_status = 'DUPLICATE' THEN 1 ELSE 0 END ASC, title ASC";
  }

  const readFacets = (facetWhereSql: string, facetArgs: (string | number)[], cacheKey: string) => {
    const hit = facetCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) return hit;
    const countries = (
      db.prepare(`SELECT DISTINCT country FROM universe_items WHERE ${facetWhereSql} AND country != '' ORDER BY country ASC LIMIT 80`).all(...facetArgs) as {
        country: string;
      }[]
    ).map((r) => r.country);
    const languages = (
      db.prepare(`SELECT DISTINCT language FROM universe_items WHERE ${facetWhereSql} AND language != '' ORDER BY language ASC LIMIT 30`).all(...facetArgs) as {
        language: string;
      }[]
    ).map((r) => r.language);
    const providers = (
      db.prepare(`SELECT DISTINCT source_provider FROM universe_items WHERE ${facetWhereSql} AND source_provider != '' ORDER BY source_provider ASC LIMIT 30`).all(...facetArgs) as {
        source_provider: string;
      }[]
    ).map((r) => r.source_provider);
    const entry = { expiresAt: Date.now() + FACET_CACHE_TTL_MS, countries, languages, providers };
    if (facetCache.size > 120) facetCache.clear();
    facetCache.set(cacheKey, entry);
    return entry;
  };

  let items: UniverseItem[] = [];
  if (trimmedQ && total < 5) {
    const candidates = (
      db
        .prepare(`SELECT * FROM universe_items WHERE ${baseWhereSql} ORDER BY ${orderBy} LIMIT 300`)
        .all(...baseArgs) as Record<string, unknown>[]
    ).map(mapUniverseRow);
    const scored = candidates
      .map((item) => ({
        item,
        score: fuzzyMatchScore(
          trimmedQ,
          item.title,
          item.titleAr,
          item.summary,
          item.country,
          item.countryAr,
          item.creatorOrPublisher,
          item.subCategory,
          item.sourceProvider,
          item.language,
        ),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);
    total = scored.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(Math.max(Number(params.page || 1), 1), totalPages);
    const offset = (page - 1) * limit;
    items = scored.slice(offset, offset + limit).map((s) => s.item);

    const facets = readFacets(baseWhereSql, baseArgs, `base:${baseWhereSql}:${baseArgs.join('|')}`);
    return {
      items,
      total,
      page,
      limit,
      totalPages,
      availableCountries: facets.countries,
      availableLanguages: facets.languages,
      availableProviders: facets.providers,
    };
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(Math.max(Number(params.page || 1), 1), totalPages);
  const offset = (page - 1) * limit;

  const rows = db
    .prepare(`SELECT * FROM universe_items WHERE ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...args, limit, offset) as Record<string, unknown>[];

  const facets = readFacets(baseWhereSql, baseArgs, `base:${baseWhereSql}:${baseArgs.join('|')}`);
  return {
    items: rows.map(mapUniverseRow),
    total,
    page,
    limit,
    totalPages,
    availableCountries: facets.countries,
    availableLanguages: facets.languages,
    availableProviders: facets.providers,
  };
}

export function listProvidersWithSecretStatus(db: DatabaseSync): ProviderRegistryRecord[] {
  const rows = db.prepare('SELECT * FROM providers ORDER BY requires_key ASC, name ASC').all() as Record<string, unknown>[];
  return rows.map((r) => {
    const slug = String(r.slug);
    const keyEnvVars = JSON.parse(String(r.key_env_vars_json || '[]')) as string[];
    let firstSecret = '';
    for (const envVar of keyEnvVars) {
      const val = getResolvedProviderKey(db, slug, envVar);
      if (val) {
        firstSecret = val;
        break;
      }
    }
    return {
      slug,
      name: String(r.name),
      adapterType: String(r.adapter_type),
      domain: String(r.domain) as ProviderRegistryRecord['domain'],
      baseUrl: String(r.base_url),
      requiresKey: Boolean(r.requires_key),
      keyEnvVars,
      hasStoredSecret: Boolean(firstSecret),
      secretHint: maskSecretValue(firstSecret),
      isEnabled: Boolean(r.is_enabled),
      isApproved: Boolean(r.is_approved),
      status: String(r.status) as ProviderRegistryRecord['status'],
      lastSyncAt: r.last_sync_at ? String(r.last_sync_at) : null,
      lastError: r.last_error ? String(r.last_error) : null,
      retryCount: Number(r.retry_count || 0),
      itemsIndexed: Number(r.items_indexed || 0),
      quotaUsed: Number(r.quota_used || 0),
      quotaLimit: Number(r.quota_limit || 1000),
    };
  });
}

export function listSyncLogs(db: DatabaseSync): SyncLogEntry[] {
  return db
    .prepare(`
      SELECT id, provider_slug AS providerSlug, started_at AS startedAt, finished_at AS finishedAt,
             status, fetched_count AS fetchedCount, inserted_count AS insertedCount,
             updated_count AS updatedCount, deduped_count AS dedupedCount, error_message AS errorMessage
      FROM sync_logs
      ORDER BY finished_at DESC
      LIMIT 35
    `)
    .all() as unknown as SyncLogEntry[];
}

export function listCountryDirectories(db: DatabaseSync, activeOnly = false): CountryDirectoryEntry[] {
  const sql = activeOnly
    ? 'SELECT code, name_en AS nameEn, name_ar AS nameAr, region, is_active AS isActive, featured_order AS featuredOrder FROM country_directories WHERE is_active = 1 ORDER BY featured_order ASC, name_en ASC'
    : 'SELECT code, name_en AS nameEn, name_ar AS nameAr, region, is_active AS isActive, featured_order AS featuredOrder FROM country_directories ORDER BY featured_order ASC, name_en ASC';
  const rows = db.prepare(sql).all() as Record<string, unknown>[];
  return rows.map((r) => ({
    code: String(r.code),
    nameEn: String(r.nameEn),
    nameAr: String(r.nameAr),
    region: String(r.region) as MediaRegion,
    isActive: Boolean(r.isActive),
    featuredOrder: Number(r.featuredOrder || 50),
  }));
}

export function computeUniverseStats(db: DatabaseSync): UniverseStatsSummary {
  if (statsCache && statsCache.expiresAt > Date.now()) {
    return statsCache.value;
  }
  const specs: { key: string; labelEn: string; labelAr: string; where: string }[] = [
    { key: 'tv', labelEn: 'Live Television', labelAr: 'التلفزيون المباشر', where: "domain = 'tv' AND media_type != 'KIDS_CONTENT'" },
    { key: 'radio', labelEn: 'Worldwide Radio', labelAr: 'الراديو العالمي', where: "domain = 'radio'" },
    { key: 'full_movies', labelEn: 'Full Movies', labelAr: 'أفلام كاملة', where: "domain = 'movie' AND content_format = 'full_feature'" },
    { key: 'trailers', labelEn: 'Movie Trailers', labelAr: 'إعلانات الأفلام', where: "domain = 'movie' AND content_format = 'trailer'" },
    { key: 'series', labelEn: 'Series & Shows', labelAr: 'المسلسلات', where: "domain = 'series'" },
    { key: 'kids', labelEn: 'Kids & Family', labelAr: 'الأطفال والعائلة', where: "media_type = 'KIDS_CONTENT'" },
    { key: 'music', labelEn: 'Music & Podcasts', labelAr: 'الموسيقى والبودكاست', where: "domain IN ('music', 'podcast')" },
    { key: 'sports', labelEn: 'Football & Sports', labelAr: 'الرياضة وكرة القدم', where: "domain IN ('football', 'sports')" },
    { key: 'events', labelEn: 'Live Events', labelAr: 'الفعاليات المباشرة', where: "domain = 'event'" },
    { key: 'video', labelEn: 'YouTube & News', labelAr: 'يوتيوب والأخبار', where: "domain IN ('video', 'news', 'tech', 'business')" },
  ];

  const categories: CategoryStatRow[] = specs.map((spec) => {
    const r = db
      .prepare(`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN is_active = 1 AND is_approved = 1 THEN 1 ELSE 0 END) AS visible,
               SUM(CASE WHEN is_active = 1 AND is_approved = 1 AND audit_status = 'VERIFIED_WORKING' THEN 1 ELSE 0 END) AS verifiedWorking,
               SUM(CASE WHEN is_active = 1 AND is_approved = 1 AND audit_status = 'TEMPORARILY_UNAVAILABLE' THEN 1 ELSE 0 END) AS intermittent,
               SUM(CASE WHEN is_active = 1 AND is_approved = 1 AND audit_status IN ('OFFICIAL_WEBSITE_AVAILABLE', 'EXTERNAL_PLAYER_REQUIRED') THEN 1 ELSE 0 END) AS externalOnly,
               SUM(CASE WHEN is_active = 1 AND is_approved = 1 AND audit_status = 'UNDER_INVESTIGATION' THEN 1 ELSE 0 END) AS untested,
               SUM(CASE WHEN audit_status IN ('STREAM_ERROR', 'OFFLINE') THEN 1 ELSE 0 END) AS failed
        FROM universe_items
        WHERE ${spec.where}
      `)
      .get() as Record<string, number | null>;
    return {
      key: spec.key,
      labelEn: spec.labelEn,
      labelAr: spec.labelAr,
      total: Number(r.total || 0),
      visible: Number(r.visible || 0),
      verifiedWorking: Number(r.verifiedWorking || 0),
      intermittent: Number(r.intermittent || 0),
      externalOnly: Number(r.externalOnly || 0),
      untested: Number(r.untested || 0),
      failed: Number(r.failed || 0),
    };
  });

  const totalCountries = (
    db.prepare("SELECT COUNT(DISTINCT country) AS cnt FROM universe_items WHERE is_active = 1 AND is_approved = 1 AND country != ''").get() as {
      cnt: number;
    }
  ).cnt;
  const fullMoviesCount = categories.find((c) => c.key === 'full_movies')?.visible || 0;
  const movieTrailersCount = categories.find((c) => c.key === 'trailers')?.visible || 0;
  const seriesCount = categories.find((c) => c.key === 'series')?.visible || 0;
  const seriesEpisodesCount = (db.prepare('SELECT COUNT(*) AS cnt FROM series_episodes').get() as { cnt: number }).cnt;
  const kidsContentCount = categories.find((c) => c.key === 'kids')?.visible || 0;
  const liveEventsCount = categories.find((c) => c.key === 'events')?.visible || 0;
  const artistsCount = (db.prepare('SELECT COUNT(*) AS cnt FROM artists WHERE is_active = 1').get() as { cnt: number }).cnt;
  const verifiedArtistsCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM artists WHERE is_active = 1 AND verification_status IN ('verified', 'official_channel')").get() as {
      cnt: number;
    }
  ).cnt;
  const companySocialPostsCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM company_social_posts WHERE status = 'published'").get() as { cnt: number }
  ).cnt;
  const southSudanRadioCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM universe_items WHERE domain = 'radio' AND region = 'south_sudan' AND is_active = 1 AND is_approved = 1").get() as {
      cnt: number;
    }
  ).cnt;
  const southSudanTvCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM universe_items WHERE domain = 'tv' AND region = 'south_sudan' AND is_active = 1 AND is_approved = 1").get() as {
      cnt: number;
    }
  ).cnt;

  const summary: UniverseStatsSummary = {
    generatedAt: new Date().toISOString(),
    totalCountries,
    fullMoviesCount,
    movieTrailersCount,
    seriesCount,
    seriesEpisodesCount,
    kidsContentCount,
    artistsCount,
    verifiedArtistsCount,
    liveEventsCount,
    companySocialPostsCount,
    southSudanRadioCount,
    southSudanTvCount,
    categories,
  };
  statsCache = { expiresAt: Date.now() + STATS_CACHE_TTL_MS, value: summary };
  return summary;
}
