import crypto from 'node:crypto';
import type { Express, Request, RequestHandler, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { isSafeHttpUrl } from '../shared/searchAndMedia.ts';
import type {
  ArtistProfile,
  CompanySocialAccount,
  CompanySocialCategory,
  CompanySocialPost,
  ContentFormat,
  FaultLayer,
  MediaAuditStatus,
  MediaClassificationType,
  MediaRegion,
  SportsFixture,
  SportsStanding,
  UniverseDomain,
} from '../shared/types.ts';
import { classifyUniverseItem, determineUniversePlayback, inferRegionFromCountry, universeItemToMediaItem } from '../shared/universeUtils.ts';
import type { AuthedRequest } from './auth.ts';
import { verifyBackupRestoreRoundTrip } from './backups.ts';
import {
  computeMediaAuditSummary,
  detectAndMarkDuplicates,
  recordProviderHealthSample,
  repairTvLogosFromIptvOrg,
  runFullDirectoryAudit,
} from './connectionManager.ts';
import { initSchema } from './db.ts';
import {
  computeUniverseStats,
  fetchAndCacheSeriesEpisodes,
  invalidateUniverseCache,
  listCountryDirectories,
  listProvidersWithSecretStatus,
  listSyncLogs,
  mapUniverseRow,
  queryUniverseItems,
  runAllEnabledProvidersSync,
  runProviderSync,
  runStreamHealthBatch,
  syncCompanyYoutubeFeed,
} from './discoveryEngine.ts';
import { deleteProviderSecrets, saveProviderSecrets } from './secrets.ts';
import { checkAndConsumeRateLimit, evaluateAuthorizedDownload, getClientIp, recordAuditLog } from './security.ts';
import { initUniverseSchema } from './universeSeed.ts';

function mapArtistRow(r: Record<string, unknown>): ArtistProfile {
  let socialLinks: ArtistProfile['socialLinks'] = {};
  let categoryTags: string[] = [];
  try {
    socialLinks = JSON.parse(String(r.social_links_json || '{}')) as ArtistProfile['socialLinks'];
  } catch {
    socialLinks = {};
  }
  try {
    categoryTags = JSON.parse(String(r.category_tags_json || '[]')) as string[];
  } catch {
    categoryTags = [];
  }
  return {
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    stageName: String(r.stage_name),
    roleType: String(r.role_type || 'musician') as ArtistProfile['roleType'],
    country: String(r.country || 'South Sudan'),
    region: String(r.region || 'south_sudan') as MediaRegion,
    bio: String(r.bio || ''),
    bioAr: String(r.bio_ar || r.bio || ''),
    avatarUrl: String(r.avatar_url || ''),
    socialLinks,
    latestRelease: String(r.latest_release || ''),
    verificationStatus: String(r.verification_status || 'candidate_unverified') as ArtistProfile['verificationStatus'],
    categoryTags,
    isFeatured: Boolean(r.is_featured),
    isActive: Boolean(r.is_active),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapCompanySocialAccount(r: Record<string, unknown>): CompanySocialAccount {
  return {
    id: String(r.id),
    platform: String(r.platform) as CompanySocialAccount['platform'],
    handle: String(r.handle || ''),
    displayName: String(r.display_name || ''),
    officialUrl: String(r.official_url || ''),
    channelId: String(r.channel_id || ''),
    connectionStatus: String(r.connection_status || 'awaiting_oauth_app') as CompanySocialAccount['connectionStatus'],
    syncError: String(r.sync_error || ''),
    lastSyncAt: r.last_sync_at ? String(r.last_sync_at) : null,
    itemsSynced: Number(r.items_synced || 0),
    notes: String(r.notes || ''),
  };
}

function mapCompanySocialPost(r: Record<string, unknown>): CompanySocialPost {
  return {
    id: String(r.id),
    platform: String(r.platform) as CompanySocialPost['platform'],
    accountId: String(r.account_id || ''),
    externalId: String(r.external_id || ''),
    category: String(r.category || 'Company Updates') as CompanySocialCategory,
    title: String(r.title || ''),
    titleAr: String(r.title_ar || r.title || ''),
    summary: String(r.summary || ''),
    summaryAr: String(r.summary_ar || r.summary || ''),
    mediaUrl: String(r.media_url || ''),
    playbackUrl: String(r.playback_url || ''),
    youtubeId: String(r.youtube_id || ''),
    thumbnailUrl: String(r.thumbnail_url || ''),
    status: String(r.status || 'published') as CompanySocialPost['status'],
    isFeatured: Boolean(r.is_featured),
    publishedAt: String(r.published_at || r.created_at),
    createdAt: String(r.created_at),
  };
}

export function registerUniverseRoutes(
  app: Express,
  db: DatabaseSync,
  guards: {
    requireAuth: RequestHandler;
    requireOwner: RequestHandler;
    requireAdminOrOwner?: RequestHandler;
    requireEditorOrAbove?: RequestHandler;
    requireOwnerOrModerator: RequestHandler;
  },
): void {
  const requireAdmin = guards.requireAdminOrOwner || guards.requireOwner;
  const requireEditor = guards.requireEditorOrAbove || guards.requireOwner;
  const requireMod = guards.requireOwnerOrModerator;

  // Public honest stats endpoint (live DB counts separated by media type & working vs external/untested/failed)
  app.get('/api/universe/stats', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(computeUniverseStats(db));
  });

  // Authorized Downloads Policy Enforcement for universe items
  app.get('/api/universe/:id/download', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const row = db.prepare('SELECT * FROM universe_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    const item = mapUniverseRow(row);
    const check = evaluateAuthorizedDownload({
      streamUrl: item.playbackUrl,
      playbackKind: item.playbackKind,
      isLive: item.isLive,
      isDownloadable: item.isDownloadable,
    });
    if (!check.allowed) {
      res.status(403).json({ error: check.reason });
      return;
    }
    res.json({
      allowed: true,
      licenseNote: check.reason,
      downloadUrl: item.playbackUrl,
      filename: `${item.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 60)}.mp4`,
    });
  });

  // Authorized Events & Sports Ticketing Guide / Reservations
  app.get('/api/universe/events/tickets', (_req: Request, res: Response) => {
    const rows = db
      .prepare(`
        SELECT id, event_title AS eventTitle, event_title_ar AS eventTitleAr, event_date AS eventDate,
               venue, country, category, ticket_status AS ticketStatus, price_label AS priceLabel,
               official_ticket_url AS officialTicketUrl, available_count AS availableCount,
               is_active AS isActive, created_at AS createdAt
        FROM event_tickets
        WHERE is_active = 1
        ORDER BY event_date ASC
        LIMIT 40
      `)
      .all() as Record<string, unknown>[];
    res.json({
      tickets: rows.map((r) => ({
        ...r,
        availableCount: Number(r.availableCount || 0),
        isActive: Boolean(r.isActive),
      })),
    });
  });

  app.post('/api/universe/events/tickets/:id/reserve', guards.requireAuth, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const authReq = req as AuthedRequest;
    const row = db.prepare('SELECT * FROM event_tickets WHERE id = ? AND is_active = 1').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Event ticket listing not found.' });
      return;
    }
    if (String(row.ticket_status) !== 'one_junubi_reservation') {
      res.status(400).json({ error: 'This event uses an official external box office link.' });
      return;
    }
    const available = Number(row.available_count || 0);
    if (available <= 0) {
      res.status(409).json({ error: 'No reservation passes remaining for this event.' });
      return;
    }
    db.prepare('UPDATE event_tickets SET available_count = available_count - 1 WHERE id = ? AND available_count > 0').run(id);
    const reservationCode = `OJT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'event_ticket_reserve',
      targetType: 'event_ticket',
      targetId: id,
      detail: `Reserved pass ${reservationCode}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.status(201).json({ ok: true, reservationCode, remaining: Math.max(0, available - 1) });
  });

  // Public paginated universe discovery endpoint
  app.get('/api/universe/items', (req: Request, res: Response) => {
    const domainsParam = typeof req.query.domains === 'string' ? req.query.domains.split(',').filter(Boolean) : undefined;
    const result = queryUniverseItems(db, {
      q: typeof req.query.q === 'string' ? req.query.q : '',
      domain: typeof req.query.domain === 'string' ? req.query.domain : undefined,
      domains: domainsParam,
      mediaType: typeof req.query.mediaType === 'string' ? req.query.mediaType : undefined,
      contentFormat: typeof req.query.contentFormat === 'string' ? req.query.contentFormat : undefined,
      kidsOnly: req.query.kidsOnly === 'true',
      comedyOnly: req.query.comedyOnly === 'true',
      youtubeOnly: req.query.youtubeOnly === 'true',
      smartTvOnly: req.query.smartTvOnly === 'true',
      genre: typeof req.query.genre === 'string' ? req.query.genre : undefined,
      subCategory: typeof req.query.subCategory === 'string' ? req.query.subCategory : undefined,
      region: typeof req.query.region === 'string' ? req.query.region : undefined,
      country: typeof req.query.country === 'string' ? req.query.country : undefined,
      language: typeof req.query.language === 'string' ? req.query.language : undefined,
      playbackKind: typeof req.query.playbackKind === 'string' ? req.query.playbackKind : undefined,
      auditStatus: typeof req.query.auditStatus === 'string' ? req.query.auditStatus : undefined,
      playableOnly: req.query.playableOnly === 'true',
      liveOnly: req.query.liveOnly === 'true',
      trendingOnly: req.query.trendingOnly === 'true',
      sort:
        req.query.sort === 'trending' || req.query.sort === 'title' ? req.query.sort : 'recent',
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 24),
    });
    res.json(result);
  });

  // Movie detail + honest similar movies endpoint
  app.get('/api/universe/movies/:id/detail', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const row = db.prepare("SELECT * FROM universe_items WHERE id = ? AND domain = 'movie'").get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    const movie = mapUniverseRow(row);
    const similarRows = db
      .prepare(`
        SELECT * FROM universe_items
        WHERE domain = 'movie' AND is_active = 1 AND is_approved = 1 AND id != ?
          AND (region = ? OR sub_category = ?)
        ORDER BY CASE WHEN content_format = 'full_feature' THEN 0 ELSE 1 END, published_at DESC
        LIMIT 6
      `)
      .all(movie.id, movie.region, movie.subCategory) as Record<string, unknown>[];

    res.json({
      movie,
      similar: similarRows.map(mapUniverseRow),
    });
  });

  // Series detail + Season & Episode directory endpoint (auto-caches TVMaze episodes on demand)
  app.get('/api/universe/series/:id/episodes', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const { series, episodes } = await fetchAndCacheSeriesEpisodes(db, id);
    if (!series) {
      res.status(404).json({ error: 'Series not found.' });
      return;
    }
    const seasons = Array.from(new Set(episodes.map((e) => e.seasonNumber))).sort((a, b) => a - b);
    res.json({ series, episodes, seasons });
  });

  // Artists, Comedians & Talent Directory
  app.get('/api/universe/artists', (req: Request, res: Response) => {
    const region = typeof req.query.region === 'string' ? req.query.region : 'all';
    const role = typeof req.query.role === 'string' ? req.query.role : 'all';
    const verification = typeof req.query.verification === 'string' ? req.query.verification : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const where: string[] = ['is_active = 1'];
    const args: (string | number)[] = [];
    if (region !== 'all') {
      where.push('region = ?');
      args.push(region);
    }
    if (role !== 'all') {
      where.push('role_type = ?');
      args.push(role);
    }
    if (verification !== 'all') {
      where.push('verification_status = ?');
      args.push(verification);
    }
    if (q) {
      const like = `%${q}%`;
      where.push('(LOWER(name) LIKE ? OR LOWER(stage_name) LIKE ? OR LOWER(country) LIKE ? OR LOWER(bio) LIKE ?)');
      args.push(like, like, like, like);
    }

    const rows = db
      .prepare(`
        SELECT * FROM artists
        WHERE ${where.join(' AND ')}
        ORDER BY CASE verification_status WHEN 'official_channel' THEN 0 WHEN 'verified' THEN 1 ELSE 2 END, is_featured DESC, name ASC
        LIMIT 120
      `)
      .all(...args) as Record<string, unknown>[];

    res.json({ artists: rows.map(mapArtistRow) });
  });

  app.get('/api/universe/artists/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const row = db.prepare('SELECT * FROM artists WHERE id = ? OR slug = ?').get(id, id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Artist profile not found.' });
      return;
    }
    const artist = mapArtistRow(row);
    const nameKey = `%${artist.name.toLowerCase()}%`;
    const relatedRows = db
      .prepare(`
        SELECT * FROM universe_items
        WHERE is_active = 1 AND is_approved = 1
          AND domain IN ('music', 'video', 'podcast')
          AND (LOWER(title) LIKE ? OR LOWER(creator_or_publisher) LIKE ?)
        ORDER BY published_at DESC
        LIMIT 12
      `)
      .all(nameKey, nameKey) as Record<string, unknown>[];

    res.json({
      artist,
      relatedItems: relatedRows.map(mapUniverseRow),
    });
  });

  // Official ONE JUNUBI Social Media Control Centre (public read view)
  app.get('/api/universe/social-hub', (req: Request, res: Response) => {
    const platform = typeof req.query.platform === 'string' ? req.query.platform : 'all';
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';

    const accountRows = db
      .prepare('SELECT * FROM company_social_accounts ORDER BY CASE platform WHEN \'youtube\' THEN 0 WHEN \'tiktok\' THEN 1 WHEN \'facebook\' THEN 2 WHEN \'whatsapp\' THEN 3 ELSE 4 END')
      .all() as Record<string, unknown>[];

    const where: string[] = ["status = 'published'"];
    const args: string[] = [];
    if (platform !== 'all') {
      where.push('platform = ?');
      args.push(platform);
    }
    if (category !== 'all') {
      where.push('category = ?');
      args.push(category);
    }

    const postRows = db
      .prepare(`SELECT * FROM company_social_posts WHERE ${where.join(' AND ')} ORDER BY is_featured DESC, published_at DESC LIMIT 80`)
      .all(...args) as Record<string, unknown>[];

    res.json({
      accounts: accountRows.map(mapCompanySocialAccount),
      posts: postRows.map(mapCompanySocialPost),
    });
  });

  // Platform internal analytics tracking
  app.post('/api/analytics/track', (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      eventType?: string;
      targetType?: string;
      targetId?: string;
      domain?: string;
      country?: string;
      region?: string;
    };
    const eventType = String(body.eventType || 'view').slice(0, 32);
    const viewerId = (req as AuthedRequest).authUser?.uid || '';
    db.prepare(`
      INSERT INTO analytics_events (id, event_type, target_type, target_id, domain, country, region, user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `ana-${crypto.randomUUID()}`,
      eventType,
      String(body.targetType || '').slice(0, 32),
      String(body.targetId || '').slice(0, 128),
      String(body.domain || '').slice(0, 32),
      String(body.country || '').slice(0, 64),
      String(body.region || '').slice(0, 32),
      viewerId,
      new Date().toISOString(),
    );
    res.json({ ok: true });
  });

  // Trending endpoint (supports region, country, and domain filters without fabricated counts)
  app.get('/api/universe/trending', (req: Request, res: Response) => {
    const region = typeof req.query.region === 'string' ? req.query.region : 'all';
    const country = typeof req.query.country === 'string' ? req.query.country : '';
    const domain = typeof req.query.domain === 'string' ? req.query.domain : 'all';

    const trendingItems = queryUniverseItems(db, {
      region,
      country,
      domain,
      trendingOnly: false,
      sort: 'trending',
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 24),
    });
    const countries = listCountryDirectories(db, true);
    res.json({
      ...trendingItems,
      countries,
    });
  });

  // Complete Football Centre & All Other Sports endpoint
  app.get('/api/universe/sports', (req: Request, res: Response) => {
    const sport = typeof req.query.sport === 'string' ? req.query.sport : 'all';
    const league = typeof req.query.league === 'string' ? req.query.league : 'all';
    const region = typeof req.query.region === 'string' ? req.query.region : 'all';
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const country = typeof req.query.country === 'string' ? req.query.country : '';

    const where: string[] = ['1=1'];
    const args: (string | number)[] = [];

    if (sport === 'football') {
      where.push("sport = 'football'");
    } else if (sport !== 'all') {
      where.push('LOWER(sport) = ?');
      args.push(sport.toLowerCase());
    }
    if (league !== 'all') {
      where.push('league_slug = ?');
      args.push(league);
    }
    if (region !== 'all') {
      where.push('region = ?');
      args.push(region);
    }
    if (status === 'live' || status === 'scheduled' || status === 'finished') {
      where.push('status = ?');
      args.push(status);
    }
    if (country) {
      where.push('LOWER(country) LIKE ?');
      args.push(`%${country.toLowerCase()}%`);
    }

    const rows = db
      .prepare(`
        SELECT id, external_id AS externalId, sport, league_slug AS leagueSlug, league_name AS leagueName,
               region, country, home_team AS homeTeam, away_team AS awayTeam,
               home_score AS homeScore, away_score AS awayScore, status, status_detail AS statusDetail,
               kickoff_at AS kickoffAt, venue, broadcaster_name AS broadcasterName,
               broadcaster_url AS broadcasterUrl, is_stream_available AS isStreamAvailable,
               source_provider AS sourceProvider, updated_at AS updatedAt
        FROM sports_fixtures
        WHERE ${where.join(' AND ')}
        ORDER BY CASE status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, kickoff_at DESC
        LIMIT 80
      `)
      .all(...args) as Record<string, unknown>[];

    const fixtures: SportsFixture[] = rows.map((r) => ({
      id: String(r.id),
      externalId: String(r.externalId),
      sport: String(r.sport),
      leagueSlug: String(r.leagueSlug),
      leagueName: String(r.leagueName),
      region: String(r.region) as SportsFixture['region'],
      country: String(r.country),
      homeTeam: String(r.homeTeam),
      awayTeam: String(r.awayTeam),
      homeScore: String(r.homeScore),
      awayScore: String(r.awayScore),
      status: String(r.status) as SportsFixture['status'],
      statusDetail: String(r.statusDetail || ''),
      kickoffAt: String(r.kickoffAt),
      venue: String(r.venue || ''),
      broadcasterName: String(r.broadcasterName || ''),
      broadcasterUrl: String(r.broadcasterUrl || ''),
      isStreamAvailable: Boolean(r.isStreamAvailable),
      sourceProvider: String(r.sourceProvider),
      updatedAt: String(r.updatedAt),
    }));

    const standingWhere: string[] = ['1=1'];
    const standingArgs: string[] = [];
    if (league !== 'all') {
      standingWhere.push('league_slug = ?');
      standingArgs.push(league);
    }
    if (region !== 'all') {
      standingWhere.push('region = ?');
      standingArgs.push(region);
    }
    const standingRows = db
      .prepare(`
        SELECT id, league_slug AS leagueSlug, league_name AS leagueName, region, country,
               rank, team_name AS teamName, team_logo AS teamLogo, played, won, drawn, lost,
               goals_for AS goalsFor, goals_against AS goalsAgainst, goal_diff AS goalDiff,
               points, updated_at AS updatedAt
        FROM sports_standings
        WHERE ${standingWhere.join(' AND ')}
        ORDER BY league_slug ASC, rank ASC
        LIMIT 200
      `)
      .all(...standingArgs) as Record<string, unknown>[];

    const standings: SportsStanding[] = standingRows.map((s) => ({
      id: String(s.id),
      leagueSlug: String(s.leagueSlug),
      leagueName: String(s.leagueName),
      region: String(s.region) as SportsStanding['region'],
      country: String(s.country),
      rank: Number(s.rank || 0),
      teamName: String(s.teamName),
      teamLogo: String(s.teamLogo || ''),
      played: Number(s.played || 0),
      won: Number(s.won || 0),
      drawn: Number(s.drawn || 0),
      lost: Number(s.lost || 0),
      goalsFor: Number(s.goalsFor || 0),
      goalsAgainst: Number(s.goalsAgainst || 0),
      goalDiff: Number(s.goalDiff || 0),
      points: Number(s.points || 0),
      updatedAt: String(s.updatedAt),
    }));

    const latestFixRow = db.prepare('SELECT MAX(updated_at) AS ts FROM sports_fixtures').get() as { ts: string | null } | undefined;
    const latestStdRow = db.prepare('SELECT MAX(updated_at) AS ts FROM sports_standings').get() as { ts: string | null } | undefined;
    const lastUpdatedAt =
      [latestFixRow?.ts, latestStdRow?.ts].filter((v): v is string => Boolean(v)).sort().reverse()[0] ||
      new Date().toISOString();

    const mediaCoverage = queryUniverseItems(db, {
      domains: sport === 'football' ? ['football'] : ['football', 'sports'],
      region: region !== 'all' ? region : undefined,
      country: country || undefined,
      limit: 18,
    });

    res.json({
      fixtures,
      standings,
      coverage: mediaCoverage.items,
      countries: listCountryDirectories(db, true),
      lastUpdatedAt,
    });
  });

  // Public provider registry & country directory summary
  app.get('/api/universe/providers', (_req: Request, res: Response) => {
    const providers = listProvidersWithSecretStatus(db).map((p) => ({
      slug: p.slug,
      name: p.name,
      domain: p.domain,
      status: p.status,
      itemsIndexed: p.itemsIndexed,
      lastSyncAt: p.lastSyncAt,
      isEnabled: p.isEnabled,
    }));
    res.json({
      providers,
      countries: listCountryDirectories(db, true),
    });
  });

  // Bridge a playable UniverseItem into media_items so favorites/saved/history FKs always work seamlessly
  app.post('/api/universe/play-bridge', (req: Request, res: Response) => {
    const { universeItemId } = req.body as { universeItemId?: string };
    if (!universeItemId) {
      res.status(400).json({ error: 'universeItemId required.' });
      return;
    }
    const row = db
      .prepare('SELECT * FROM universe_items WHERE id = ?')
      .get(universeItemId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Universe item not found.' });
      return;
    }
    const item = mapUniverseRow(row);
    const mapped = universeItemToMediaItem(item);

    db.prepare(`
      INSERT OR IGNORE INTO media_items (
        id, title, title_ar, category, region, country, country_ar, language,
        artist_or_host, description, description_ar, stream_url, fallback_url,
        alternative_stream_url, subtitles_url, is_downloadable,
        youtube_id, playback_kind, provider_name, is_live, is_vip, is_featured,
        is_active, views_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      mapped.id,
      mapped.title,
      mapped.titleAr,
      mapped.category,
      mapped.region,
      mapped.country,
      mapped.countryAr,
      mapped.language,
      mapped.artistOrHost,
      mapped.description,
      mapped.descriptionAr,
      mapped.streamUrl,
      mapped.fallbackUrl,
      mapped.alternativeStreamUrl || '',
      mapped.subtitlesUrl || '',
      mapped.isDownloadable ? 1 : 0,
      mapped.youtubeId,
      mapped.playbackKind,
      mapped.providerName,
      mapped.isLive ? 1 : 0,
      0,
      0,
      1,
      mapped.viewsCount,
      mapped.createdAt,
    );

    const authReq = req as AuthedRequest;
    if (authReq.authUser) {
      db.prepare(`
        INSERT INTO view_history (id, user_id, media_id, progress_seconds, played_at)
        VALUES (?, ?, ?, 0, ?)
      `).run(`vh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, authReq.authUser.uid, mapped.id, new Date().toISOString());
    }

    db.prepare(`
      INSERT INTO analytics_events (id, event_type, target_type, target_id, domain, country, region, user_id, created_at)
      VALUES (?, 'play', 'universe_item', ?, ?, ?, ?, ?, ?)
    `).run(
      `ana-${crypto.randomUUID()}`,
      item.id,
      item.domain,
      item.country,
      item.region,
      authReq.authUser?.uid || '',
      new Date().toISOString(),
    );

    res.json({ mediaItem: mapped });
  });

  // --- OWNER STUDIO CONTENT ENGINE ENDPOINTS ---
  app.get('/api/owner/universe-state', requireMod, (_req: Request, res: Response) => {
    const providers = listProvidersWithSecretStatus(db);
    const syncLogs = listSyncLogs(db);
    const countries = listCountryDirectories(db, false);
    const failedStreams = (
      db
        .prepare("SELECT * FROM universe_items WHERE stream_health IN ('failed', 'intermittent') ORDER BY updated_at DESC LIMIT 40")
        .all() as Record<string, unknown>[]
    ).map(mapUniverseRow);

    const latestUniverse = (
      db
        .prepare('SELECT * FROM universe_items ORDER BY updated_at DESC LIMIT 60')
        .all() as Record<string, unknown>[]
    ).map(mapUniverseRow);

    const countsRow = db
      .prepare(`
        SELECT COUNT(*) AS totalUniverse,
               SUM(CASE WHEN is_playable = 1 THEN 1 ELSE 0 END) AS playableCount,
               SUM(CASE WHEN stream_health = 'failed' THEN 1 ELSE 0 END) AS failedCount
        FROM universe_items
      `)
      .get() as { totalUniverse: number; playableCount: number | null; failedCount: number | null };

    const fixturesCount = (db.prepare('SELECT COUNT(*) AS cnt FROM sports_fixtures').get() as { cnt: number }).cnt;
    const artists = (
      db.prepare('SELECT * FROM artists ORDER BY verification_status ASC, is_featured DESC, name ASC LIMIT 120').all() as Record<
        string,
        unknown
      >[]
    ).map(mapArtistRow);
    const companySocialAccounts = (
      db.prepare('SELECT * FROM company_social_accounts').all() as Record<string, unknown>[]
    ).map(mapCompanySocialAccount);
    const companySocialPosts = (
      db.prepare('SELECT * FROM company_social_posts ORDER BY published_at DESC LIMIT 80').all() as Record<string, unknown>[]
    ).map(mapCompanySocialPost);
    const universeStats = computeUniverseStats(db);

    res.json({
      providers,
      syncLogs,
      countries,
      failedStreams,
      latestUniverse,
      artists,
      companySocialAccounts,
      companySocialPosts,
      universeStats,
      stats: {
        totalUniverse: countsRow.totalUniverse,
        playableCount: Number(countsRow.playableCount || 0),
        failedCount: Number(countsRow.failedCount || 0),
        fixturesCount,
      },
    });
  });

  app.post('/api/owner/providers/:slug/sync', requireAdmin, async (req: Request, res: Response) => {
    const slug = String(req.params.slug);
    const authReq = req as AuthedRequest;
    if (slug === 'all') {
      const outcome = await runAllEnabledProvidersSync(db);
      recordAuditLog(db, {
        actorId: authReq.authUser!.uid,
        actorRole: authReq.authUser!.role,
        action: 'provider_sync_all',
        targetType: 'provider',
        targetId: 'all',
        ipAddress: getClientIp(req.headers, req.ip),
      });
      res.json(outcome);
      return;
    }
    const result = await runProviderSync(db, slug);
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'provider_sync',
      targetType: 'provider',
      targetId: slug,
      status: result.ok ? 'ok' : 'alert',
      detail: result.error || `inserted=${result.inserted} updated=${result.updated}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.patch('/api/owner/providers/:slug', requireAdmin, (req: Request, res: Response) => {
    const slug = String(req.params.slug);
    const { isEnabled, isApproved, quotaLimit } = req.body as {
      isEnabled?: boolean;
      isApproved?: boolean;
      quotaLimit?: number;
    };
    const existing = db.prepare('SELECT * FROM providers WHERE slug = ?').get(slug) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const nextEnabled = isEnabled !== undefined ? isEnabled : Boolean(existing.is_enabled);
    const nextApproved = isApproved !== undefined ? isApproved : Boolean(existing.is_approved);
    const nextStatus = !nextEnabled ? 'disabled' : String(existing.status) === 'disabled' ? 'connected' : String(existing.status);
    db.prepare(`
      UPDATE providers
      SET is_enabled = ?, is_approved = ?, status = ?, quota_limit = ?
      WHERE slug = ?
    `).run(
      nextEnabled ? 1 : 0,
      nextApproved ? 1 : 0,
      nextStatus,
      quotaLimit ?? Number(existing.quota_limit || 1000),
      slug,
    );
    res.json({ ok: true });
  });

  app.put('/api/owner/providers/:slug/secrets', guards.requireOwner, (req: Request, res: Response) => {
    const slug = String(req.params.slug);
    const authReq = req as AuthedRequest;
    const { secrets } = req.body as { secrets?: Record<string, string> };
    if (!secrets || typeof secrets !== 'object') {
      res.status(400).json({ error: 'Secrets map required.' });
      return;
    }
    saveProviderSecrets(db, slug, secrets, authReq.authUser!.uid);
    db.prepare("UPDATE providers SET status = 'connected', last_error = NULL WHERE slug = ?").run(slug);
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'provider_secret_update',
      targetType: 'provider',
      targetId: slug,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true });
  });

  app.delete('/api/owner/providers/:slug/secrets', guards.requireOwner, (req: Request, res: Response) => {
    const slug = String(req.params.slug);
    const authReq = req as AuthedRequest;
    deleteProviderSecrets(db, slug);
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'provider_secret_delete',
      targetType: 'provider',
      targetId: slug,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true });
  });

  app.post('/api/owner/streams/health-check', requireMod, async (req: Request, res: Response) => {
    const authReq = req as AuthedRequest;
    const report = await runStreamHealthBatch(db, 25);
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'stream_health_batch',
      detail: JSON.stringify(report),
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true, ...report });
  });

  app.post('/api/owner/countries', requireEditor, (req: Request, res: Response) => {
    const { code, nameEn, nameAr, region, featuredOrder } = req.body as {
      code?: string;
      nameEn?: string;
      nameAr?: string;
      region?: string;
      featuredOrder?: number;
    };
    if (!code || !nameEn) {
      res.status(400).json({ error: 'Country code and English name are required.' });
      return;
    }
    const cleanCode = code.trim().toUpperCase().slice(0, 4);
    const resolvedRegion = region || inferRegionFromCountry(nameEn);
    db.prepare(`
      INSERT INTO country_directories (code, name_en, name_ar, region, is_active, featured_order)
      VALUES (?, ?, ?, ?, 1, ?)
      ON CONFLICT(code) DO UPDATE SET
        name_en = excluded.name_en,
        name_ar = excluded.name_ar,
        region = excluded.region,
        featured_order = excluded.featured_order
    `).run(cleanCode, nameEn.trim(), (nameAr || nameEn).trim(), resolvedRegion, Number(featuredOrder || 50));
    res.json({ ok: true });
  });

  app.patch('/api/owner/countries/:code', requireEditor, (req: Request, res: Response) => {
    const code = String(req.params.code).toUpperCase();
    const { isActive } = req.body as { isActive?: boolean };
    db.prepare('UPDATE country_directories SET is_active = ? WHERE code = ?').run(isActive ? 1 : 0, code);
    res.json({ ok: true });
  });

  app.post('/api/owner/universe', requireEditor, (req: Request, res: Response) => {
    const body = req.body as {
      title?: string;
      titleAr?: string;
      domain?: UniverseDomain;
      mediaType?: MediaClassificationType;
      contentFormat?: ContentFormat;
      genres?: string[];
      releaseYear?: number | null;
      ageRating?: string;
      castOrDirector?: string;
      subCategory?: string;
      summary?: string;
      country?: string;
      language?: string;
      creatorOrPublisher?: string;
      sourceUrl?: string;
      playbackUrl?: string;
      isTrending?: boolean;
      isFeatured?: boolean;
    };
    if (!body.title || !body.sourceUrl || !isSafeHttpUrl(body.sourceUrl)) {
      res.status(400).json({ error: 'Valid title and http(s) sourceUrl are required.' });
      return;
    }
    if (body.playbackUrl && !isSafeHttpUrl(body.playbackUrl)) {
      res.status(400).json({ error: 'Invalid playbackUrl scheme.' });
      return;
    }
    const now = new Date().toISOString();
    const domain = body.domain || 'news';
    const country = body.country || 'South Sudan';
    const region = inferRegionFromCountry(country);
    const pb = determineUniversePlayback({ playbackUrl: body.playbackUrl || '' });
    const cls = classifyUniverseItem({
      domain,
      subCategory: body.subCategory || 'Curated',
      sourceProvider: 'Owner Studio',
      playbackKind: pb.playbackKind,
      playbackUrl: body.playbackUrl || '',
      title: body.title,
      publishedAt: now,
    });
    const id = `uni-manual-${Date.now()}`;
    const dedupHash = `${domain}::${body.title.toLowerCase()}::${id}`;
    db.prepare(`
      INSERT INTO universe_items (
        id, external_id, dedup_hash, domain, media_type, content_format, genres_json,
        release_year, age_rating, cast_or_director, sub_category, title, title_ar, summary, summary_ar,
        region, country, country_ar, language, creator_or_publisher, source_provider,
        source_url, playback_url, youtube_id, playback_kind, is_playable, is_live,
        stream_health, last_checked_at, thumbnail_url, published_at, event_date,
        location_text, watch_providers_json, metric_label, metric_value,
        is_trending, is_featured, is_approved, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, id, dedupHash, domain,
      body.mediaType || cls.mediaType,
      body.contentFormat || cls.contentFormat,
      JSON.stringify(body.genres?.length ? body.genres : cls.genres),
      body.releaseYear ?? cls.releaseYear,
      body.ageRating || cls.ageRating,
      body.castOrDirector || '',
      body.subCategory || 'Curated', body.title.trim(),
      (body.titleAr || body.title).trim(), body.summary || '', body.summary || '',
      region, country, country, body.language || 'English',
      body.creatorOrPublisher || 'ONE JUNUBI Editorial', 'Owner Studio',
      body.sourceUrl.trim(), pb.isPlayable ? (body.playbackUrl || '').trim() : '', '',
      pb.playbackKind, pb.isPlayable ? 1 : 0, 0, pb.streamHealth, now, '', now, '',
      country, '["ONE JUNUBI Curated"]', 'Owner Curated', null,
      body.isTrending ? 1 : 0, body.isFeatured ? 1 : 0, 1, 1, now, now,
    );
    res.status(201).json({ ok: true, id });
  });

  app.put('/api/owner/universe/:id', requireEditor, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM universe_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    const body = req.body as Partial<{
      title: string;
      titleAr: string;
      domain: UniverseDomain;
      mediaType: MediaClassificationType;
      contentFormat: ContentFormat;
      subCategory: string;
      summary: string;
      country: string;
      language: string;
      creatorOrPublisher: string;
      sourceUrl: string;
      playbackUrl: string;
      thumbnailUrl: string;
      ageRating: string;
      castOrDirector: string;
      isTrending: boolean;
      isFeatured: boolean;
      isApproved: boolean;
      isActive: boolean;
    }>;
    const nextSourceUrl = body.sourceUrl !== undefined ? body.sourceUrl.trim() : String(existing.source_url);
    const nextPlaybackUrl = body.playbackUrl !== undefined ? body.playbackUrl.trim() : String(existing.playback_url);
    const nextThumbnailUrl =
      body.thumbnailUrl !== undefined ? body.thumbnailUrl.trim() : String(existing.thumbnail_url || '');
    if (nextSourceUrl && !isSafeHttpUrl(nextSourceUrl)) {
      res.status(400).json({ error: 'Invalid sourceUrl.' });
      return;
    }
    if (nextPlaybackUrl && !isSafeHttpUrl(nextPlaybackUrl)) {
      res.status(400).json({ error: 'Invalid playbackUrl.' });
      return;
    }
    if (nextThumbnailUrl && !isSafeHttpUrl(nextThumbnailUrl)) {
      res.status(400).json({ error: 'Invalid thumbnailUrl.' });
      return;
    }
    const nextCountry = body.country !== undefined ? body.country.trim() : String(existing.country);
    const nextDomain = body.domain || (String(existing.domain) as UniverseDomain);
    const pb = determineUniversePlayback({ playbackUrl: nextPlaybackUrl });

    db.prepare(`
      UPDATE universe_items
      SET title = ?, title_ar = ?, domain = ?, media_type = ?, content_format = ?, sub_category = ?,
          summary = ?, country = ?, country_ar = ?, region = ?, language = ?, creator_or_publisher = ?,
          source_url = ?, playback_url = ?, thumbnail_url = ?, playback_kind = ?, is_playable = ?, stream_health = ?,
          age_rating = ?, cast_or_director = ?, is_trending = ?, is_featured = ?, is_approved = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      body.title !== undefined ? body.title.trim() : String(existing.title),
      body.titleAr !== undefined ? body.titleAr.trim() : String(existing.title_ar),
      nextDomain,
      body.mediaType || String(existing.media_type),
      body.contentFormat || String(existing.content_format),
      body.subCategory !== undefined ? body.subCategory.trim() : String(existing.sub_category),
      body.summary !== undefined ? body.summary.trim() : String(existing.summary),
      nextCountry,
      nextCountry,
      inferRegionFromCountry(nextCountry),
      body.language !== undefined ? body.language.trim() : String(existing.language),
      body.creatorOrPublisher !== undefined ? body.creatorOrPublisher.trim() : String(existing.creator_or_publisher),
      nextSourceUrl,
      pb.isPlayable ? nextPlaybackUrl : '',
      nextThumbnailUrl,
      pb.playbackKind,
      pb.isPlayable ? 1 : 0,
      pb.streamHealth,
      body.ageRating !== undefined ? body.ageRating.trim() : String(existing.age_rating || 'All Audiences'),
      body.castOrDirector !== undefined ? body.castOrDirector.trim() : String(existing.cast_or_director || ''),
      body.isTrending !== undefined ? (body.isTrending ? 1 : 0) : Number(existing.is_trending),
      body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : Number(existing.is_featured),
      body.isApproved !== undefined ? (body.isApproved ? 1 : 0) : Number(existing.is_approved),
      body.isActive !== undefined ? (body.isActive ? 1 : 0) : Number(existing.is_active),
      new Date().toISOString(),
      id,
    );
    res.json({ ok: true });
  });

  app.patch('/api/owner/universe/:id', requireMod, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const { isApproved, isActive, isTrending, isFeatured } = req.body as {
      isApproved?: boolean;
      isActive?: boolean;
      isTrending?: boolean;
      isFeatured?: boolean;
    };
    const row = db.prepare('SELECT is_approved, is_active, is_trending, is_featured FROM universe_items WHERE id = ?').get(id) as
      | { is_approved: number; is_active: number; is_trending: number; is_featured: number }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    db.prepare(`
      UPDATE universe_items
      SET is_approved = ?, is_active = ?, is_trending = ?, is_featured = ?, updated_at = ?
      WHERE id = ?
    `).run(
      isApproved !== undefined ? (isApproved ? 1 : 0) : row.is_approved,
      isActive !== undefined ? (isActive ? 1 : 0) : row.is_active,
      isTrending !== undefined ? (isTrending ? 1 : 0) : row.is_trending,
      isFeatured !== undefined ? (isFeatured ? 1 : 0) : row.is_featured,
      new Date().toISOString(),
      id,
    );
    res.json({ ok: true });
  });

  app.delete('/api/owner/universe/:id', requireEditor, (req: Request, res: Response) => {
    db.prepare('DELETE FROM universe_items WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  // Owner / Editor Artists Directory CRUD
  app.post('/api/owner/artists', requireEditor, (req: Request, res: Response) => {
    const body = req.body as Partial<ArtistProfile>;
    const name = (body.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Artist name is required.' });
      return;
    }
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36).slice(-4)}`;
    const id = `art-${crypto.randomUUID()}`;
    const country = (body.country || 'South Sudan').trim();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO artists (
        id, slug, name, stage_name, role_type, country, region, bio, bio_ar, avatar_url,
        social_links_json, latest_release, verification_status, category_tags_json, is_featured, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      id,
      slug,
      name,
      (body.stageName || name).trim(),
      body.roleType || 'musician',
      country,
      body.region || inferRegionFromCountry(country),
      (body.bio || '').trim(),
      (body.bioAr || body.bio || '').trim(),
      body.avatarUrl && isSafeHttpUrl(body.avatarUrl) ? body.avatarUrl : '',
      JSON.stringify(body.socialLinks || {}),
      (body.latestRelease || '').trim(),
      body.verificationStatus || 'candidate_unverified',
      JSON.stringify(Array.isArray(body.categoryTags) ? body.categoryTags : []),
      body.isFeatured ? 1 : 0,
      now,
      now,
    );
    res.status(201).json({ ok: true, id });
  });

  app.patch('/api/owner/artists/:id', requireEditor, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM artists WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Artist not found.' });
      return;
    }
    const body = req.body as Partial<ArtistProfile>;
    const country = body.country !== undefined ? body.country.trim() : String(existing.country);
    db.prepare(`
      UPDATE artists
      SET name = ?, stage_name = ?, role_type = ?, country = ?, region = ?, bio = ?, bio_ar = ?,
          social_links_json = ?, latest_release = ?, verification_status = ?, category_tags_json = ?,
          is_featured = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      body.name !== undefined ? body.name.trim() : String(existing.name),
      body.stageName !== undefined ? body.stageName.trim() : String(existing.stage_name),
      body.roleType || String(existing.role_type),
      country,
      body.region || inferRegionFromCountry(country),
      body.bio !== undefined ? body.bio.trim() : String(existing.bio),
      body.bioAr !== undefined ? body.bioAr.trim() : String(existing.bio_ar),
      body.socialLinks !== undefined ? JSON.stringify(body.socialLinks) : String(existing.social_links_json),
      body.latestRelease !== undefined ? body.latestRelease.trim() : String(existing.latest_release),
      body.verificationStatus || String(existing.verification_status),
      body.categoryTags !== undefined ? JSON.stringify(body.categoryTags) : String(existing.category_tags_json),
      body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : Number(existing.is_featured),
      body.isActive !== undefined ? (body.isActive ? 1 : 0) : Number(existing.is_active),
      new Date().toISOString(),
      id,
    );
    res.json({ ok: true });
  });

  app.delete('/api/owner/artists/:id', requireEditor, (req: Request, res: Response) => {
    db.prepare('DELETE FROM artists WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  // Owner Official ONE JUNUBI Social Control Centre endpoints
  app.post('/api/owner/company-social/sync-youtube', requireEditor, async (_req: Request, res: Response) => {
    const result = await syncCompanyYoutubeFeed(db);
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.patch('/api/owner/company-social/accounts/:id', requireAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM company_social_accounts WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Social account not found.' });
      return;
    }
    const body = req.body as Partial<CompanySocialAccount>;
    const officialUrl = body.officialUrl !== undefined ? body.officialUrl.trim() : String(existing.official_url || '');
    if (officialUrl && !isSafeHttpUrl(officialUrl)) {
      res.status(400).json({ error: 'Invalid officialUrl.' });
      return;
    }
    db.prepare(`
      UPDATE company_social_accounts
      SET handle = ?, display_name = ?, official_url = ?, channel_id = ?, connection_status = ?, notes = ?
      WHERE id = ?
    `).run(
      body.handle !== undefined ? body.handle.trim() : String(existing.handle),
      body.displayName !== undefined ? body.displayName.trim() : String(existing.display_name),
      officialUrl,
      body.channelId !== undefined ? body.channelId.trim() : String(existing.channel_id),
      body.connectionStatus || (officialUrl && String(existing.platform) === 'instagram' ? 'awaiting_oauth_app' : String(existing.connection_status)),
      body.notes !== undefined ? body.notes.trim() : String(existing.notes),
      id,
    );
    res.json({ ok: true });
  });

  app.post('/api/owner/company-social/posts', requireEditor, (req: Request, res: Response) => {
    const body = req.body as Partial<CompanySocialPost>;
    const title = (body.title || '').trim();
    if (!title) {
      res.status(400).json({ error: 'Post title is required.' });
      return;
    }
    const mediaUrl = (body.mediaUrl || '').trim();
    const playbackUrl = (body.playbackUrl || '').trim();
    if ((mediaUrl && !isSafeHttpUrl(mediaUrl)) || (playbackUrl && !isSafeHttpUrl(playbackUrl))) {
      res.status(400).json({ error: 'Invalid media or playback URL.' });
      return;
    }
    const now = new Date().toISOString();
    const id = `csp-${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO company_social_posts (
        id, platform, account_id, external_id, category, title, title_ar, summary, summary_ar,
        media_url, playback_url, youtube_id, thumbnail_url, status, is_featured, published_at, created_at
      ) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      body.platform || 'one_junubi',
      body.accountId || '',
      body.category || 'Company Updates',
      title,
      (body.titleAr || title).trim(),
      (body.summary || '').trim(),
      (body.summaryAr || body.summary || '').trim(),
      mediaUrl,
      playbackUrl,
      body.youtubeId || '',
      body.thumbnailUrl && isSafeHttpUrl(body.thumbnailUrl) ? body.thumbnailUrl : '',
      body.status === 'draft' ? 'draft' : 'published',
      body.isFeatured ? 1 : 0,
      now,
      now,
    );
    res.status(201).json({ ok: true, id });
  });

  app.patch('/api/owner/company-social/posts/:id', requireEditor, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM company_social_posts WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Company social post not found.' });
      return;
    }
    const body = req.body as Partial<CompanySocialPost>;
    const mediaUrl = body.mediaUrl !== undefined ? body.mediaUrl.trim() : String(existing.media_url || '');
    const playbackUrl = body.playbackUrl !== undefined ? body.playbackUrl.trim() : String(existing.playback_url || '');
    const thumbnailUrl = body.thumbnailUrl !== undefined ? body.thumbnailUrl.trim() : String(existing.thumbnail_url || '');
    if (
      (mediaUrl && !isSafeHttpUrl(mediaUrl)) ||
      (playbackUrl && !isSafeHttpUrl(playbackUrl)) ||
      (thumbnailUrl && !isSafeHttpUrl(thumbnailUrl))
    ) {
      res.status(400).json({ error: 'Invalid media, playback, or thumbnail URL.' });
      return;
    }
    const allowedPlatforms = new Set(['youtube', 'facebook', 'tiktok', 'whatsapp', 'instagram', 'one_junubi']);
    const nextPlatform =
      body.platform && allowedPlatforms.has(body.platform) ? body.platform : String(existing.platform);
    db.prepare(`
      UPDATE company_social_posts
      SET platform = ?, category = ?, title = ?, title_ar = ?, summary = ?, summary_ar = ?,
          media_url = ?, playback_url = ?, thumbnail_url = ?, status = ?, is_featured = ?
      WHERE id = ?
    `).run(
      nextPlatform,
      body.category || String(existing.category),
      body.title !== undefined ? body.title.trim() : String(existing.title),
      body.titleAr !== undefined ? body.titleAr.trim() : String(existing.title_ar),
      body.summary !== undefined ? body.summary.trim() : String(existing.summary),
      body.summaryAr !== undefined ? body.summaryAr.trim() : String(existing.summary_ar),
      mediaUrl,
      playbackUrl,
      thumbnailUrl,
      body.status === 'draft' ? 'draft' : body.status === 'published' ? 'published' : String(existing.status),
      body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : Number(existing.is_featured),
      id,
    );
    res.json({ ok: true });
  });

  app.delete('/api/owner/company-social/posts/:id', requireEditor, (req: Request, res: Response) => {
    db.prepare('DELETE FROM company_social_posts WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  // Owner / Editor Series Episode management
  app.post('/api/owner/series/:id/episodes', requireEditor, (req: Request, res: Response) => {
    const seriesId = String(req.params.id);
    const series = db.prepare("SELECT id FROM universe_items WHERE id = ? AND domain = 'series'").get(seriesId);
    if (!series) {
      res.status(404).json({ error: 'Series not found.' });
      return;
    }
    const body = req.body as {
      seasonNumber?: number;
      episodeNumber?: number;
      title?: string;
      airDate?: string;
      runtimeMinutes?: number;
      summary?: string;
      streamOrSourceUrl?: string;
    };
    const seasonNumber = Math.max(1, Number(body.seasonNumber || 1));
    const episodeNumber = Math.max(1, Number(body.episodeNumber || 1));
    const title = (body.title || `Episode ${episodeNumber}`).trim();
    const url = (body.streamOrSourceUrl || '').trim();
    if (url && !isSafeHttpUrl(url)) {
      res.status(400).json({ error: 'Invalid episode streamOrSourceUrl.' });
      return;
    }
    const epId = `ep-${seriesId}-s${seasonNumber}-e${episodeNumber}`;
    db.prepare(`
      INSERT OR REPLACE INTO series_episodes (
        id, series_id, external_id, season_number, episode_number, title, air_date,
        runtime_minutes, summary, stream_or_source_url, playback_kind, thumbnail_url, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
    `).run(
      epId,
      seriesId,
      `manual-${epId}`,
      seasonNumber,
      episodeNumber,
      title,
      (body.airDate || '').trim(),
      body.runtimeMinutes ? Number(body.runtimeMinutes) : null,
      (body.summary || '').trim(),
      url,
      url.includes('.m3u8') ? 'hls' : url.endsWith('.mp4') ? 'mp4' : 'external',
      new Date().toISOString(),
    );
    res.status(201).json({ ok: true, id: epId });
  });

  app.patch('/api/owner/series/:id/episodes/:epId', requireEditor, (req: Request, res: Response) => {
    const seriesId = String(req.params.id);
    const epId = String(req.params.epId);
    const existing = db
      .prepare('SELECT * FROM series_episodes WHERE id = ? AND series_id = ?')
      .get(epId, seriesId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Episode not found.' });
      return;
    }
    const body = req.body as {
      seasonNumber?: number;
      episodeNumber?: number;
      title?: string;
      airDate?: string;
      runtimeMinutes?: number | null;
      summary?: string;
      streamOrSourceUrl?: string;
    };
    const nextUrl =
      body.streamOrSourceUrl !== undefined
        ? String(body.streamOrSourceUrl || '').trim()
        : String(existing.stream_or_source_url || '');
    if (nextUrl && !isSafeHttpUrl(nextUrl)) {
      res.status(400).json({ error: 'Invalid episode streamOrSourceUrl.' });
      return;
    }
    const nextSeason =
      body.seasonNumber !== undefined ? Math.max(1, Number(body.seasonNumber)) : Number(existing.season_number);
    const nextEpisode =
      body.episodeNumber !== undefined ? Math.max(1, Number(body.episodeNumber)) : Number(existing.episode_number);
    const nextTitle =
      body.title !== undefined ? String(body.title).trim() || String(existing.title) : String(existing.title);
    const nextAirDate = body.airDate !== undefined ? String(body.airDate).trim() : String(existing.air_date || '');
    const nextRuntime =
      body.runtimeMinutes !== undefined
        ? body.runtimeMinutes === null
          ? null
          : Number(body.runtimeMinutes)
        : (existing.runtime_minutes as number | null);
    const nextSummary = body.summary !== undefined ? String(body.summary).trim() : String(existing.summary || '');
    const nextPlaybackKind = nextUrl.includes('.m3u8')
      ? 'hls'
      : nextUrl.endsWith('.mp4')
        ? 'mp4'
        : nextUrl
          ? 'external'
          : String(existing.playback_kind || 'external');

    try {
      db.prepare(`
        UPDATE series_episodes
        SET season_number = ?, episode_number = ?, title = ?, air_date = ?,
            runtime_minutes = ?, summary = ?, stream_or_source_url = ?, playback_kind = ?, updated_at = ?
        WHERE id = ? AND series_id = ?
      `).run(
        nextSeason,
        nextEpisode,
        nextTitle,
        nextAirDate,
        nextRuntime,
        nextSummary,
        nextUrl,
        nextPlaybackKind,
        new Date().toISOString(),
        epId,
        seriesId,
      );
    } catch {
      res.status(409).json({ error: 'Another episode already exists for that season and episode number.' });
      return;
    }
    res.json({ ok: true, id: epId });
  });

  app.delete('/api/owner/series/:id/episodes/:epId', requireEditor, (req: Request, res: Response) => {
    const seriesId = String(req.params.id);
    const epId = String(req.params.epId);
    const result = db
      .prepare('DELETE FROM series_episodes WHERE id = ? AND series_id = ?')
      .run(epId, seriesId);
    if (!result.changes) {
      res.status(404).json({ error: 'Episode not found.' });
      return;
    }
    res.json({ ok: true, deletedId: epId });
  });

  // Owner / Editor Event Tickets management
  app.post('/api/owner/events/tickets', requireEditor, (req: Request, res: Response) => {
    const body = req.body as {
      eventTitle?: string;
      eventTitleAr?: string;
      eventDate?: string;
      venue?: string;
      country?: string;
      category?: string;
      ticketStatus?: string;
      priceLabel?: string;
      officialTicketUrl?: string;
      availableCount?: number;
    };
    if (!body.eventTitle?.trim() || !body.venue?.trim()) {
      res.status(400).json({ error: 'Event title and venue are required.' });
      return;
    }
    if (body.officialTicketUrl && !isSafeHttpUrl(body.officialTicketUrl)) {
      res.status(400).json({ error: 'Invalid officialTicketUrl.' });
      return;
    }
    const id = `tkt-${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO event_tickets (
        id, event_title, event_title_ar, event_date, venue, country, category,
        ticket_status, price_label, official_ticket_url, available_count, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      id,
      body.eventTitle.trim(),
      (body.eventTitleAr || body.eventTitle).trim(),
      (body.eventDate || new Date().toISOString().slice(0, 10)).trim(),
      body.venue.trim(),
      (body.country || 'South Sudan').trim(),
      body.category || 'culture',
      body.ticketStatus || 'one_junubi_reservation',
      (body.priceLabel || 'Community RSVP').trim(),
      (body.officialTicketUrl || '').trim(),
      Math.max(0, Number(body.availableCount || 0)),
      new Date().toISOString(),
    );
    res.status(201).json({ ok: true, id });
  });

  // Verified Backup Restore Round-Trip Test (runs safely on ephemeral in-memory DB)
  app.post('/api/owner/backups/verify-restore', guards.requireOwner, (_req: Request, res: Response) => {
    const report = verifyBackupRestoreRoundTrip(db, (memDb) => {
      initSchema(memDb);
      initUniverseSchema(memDb);
    });
    res.status(report.ok ? 200 : 500).json(report);
  });

  app.get('/api/owner/check-sync-health', requireMod, (_req: Request, res: Response) => {
    const providers = listProvidersWithSecretStatus(db);
    res.json({ ok: true, providersCount: providers.length });
  });

  // Lightweight rate-limited client playback telemetry for Connection Manager
  const VALID_FAULT_LAYERS = new Set<string>([
    '',
    'one_junubi_app',
    'database',
    'internet_connectivity',
    'external_broadcaster',
    'browser_embed_restriction',
  ]);
  const VALID_AUDIT_STATUSES = new Set<MediaAuditStatus>([
    'VERIFIED_WORKING',
    'OFFICIAL_WEBSITE_AVAILABLE',
    'EXTERNAL_PLAYER_REQUIRED',
    'TEMPORARILY_UNAVAILABLE',
    'STREAM_ERROR',
    'OFFLINE',
    'UNDER_INVESTIGATION',
    'DUPLICATE',
  ]);

  app.post('/api/universe/report-playback', (req: Request, res: Response) => {
    const ip = getClientIp(req.headers, req.ip);
    const limit = checkAndConsumeRateLimit(db, `telemetry:${ip}`, 40, 60);
    if (!limit.allowed) {
      res.status(429).json({ ok: false });
      return;
    }
    const body = (req.body || {}) as {
      itemId?: string;
      providerName?: string;
      ok?: boolean;
      responseTimeMs?: number;
      startupTimeMs?: number;
      interruptionCount?: number;
      faultLayer?: string;
      errorMessage?: string;
    };
    const responseTimeMs = Math.min(Math.max(Number(body.responseTimeMs || 0), 0), 30000);
    const startupTimeMs =
      typeof body.startupTimeMs === 'number' && Number.isFinite(body.startupTimeMs) && body.startupTimeMs > 0
        ? Math.min(Math.round(body.startupTimeMs), 30000)
        : null;
    const interruptionCount = Math.min(Math.max(Math.round(Number(body.interruptionCount || 0)), 0), 500);
    const faultLayer = VALID_FAULT_LAYERS.has(String(body.faultLayer || ''))
      ? (String(body.faultLayer || '') as FaultLayer)
      : 'external_broadcaster';

    const providerName = String(body.providerName || '').slice(0, 64);
    if (providerName) {
      recordProviderHealthSample(db, providerName, {
        ok: Boolean(body.ok),
        responseTimeMs,
        startupTimeMs,
        interruptionCount,
        faultLayer: body.ok ? '' : faultLayer,
        errorMessage: body.ok ? '' : String(body.errorMessage || '').slice(0, 180),
      });
    }

    const itemId = String(body.itemId || '').slice(0, 128);
    if (itemId) {
      const existing = db.prepare('SELECT id FROM universe_items WHERE id = ?').get(itemId);
      if (existing) {
        const now = new Date().toISOString();
        if (body.ok) {
          db.prepare(`
            UPDATE universe_items
            SET response_time_ms = ?,
                startup_time_ms = COALESCE(?, startup_time_ms),
                interruption_count = COALESCE(interruption_count, 0) + ?,
                last_checked_at = ?,
                last_verified_at = ?,
                consecutive_failures = 0
            WHERE id = ?
          `).run(Math.round(responseTimeMs), startupTimeMs, interruptionCount, now, now, itemId);
        } else {
          db.prepare(`
            UPDATE universe_items
            SET response_time_ms = ?,
                interruption_count = COALESCE(interruption_count, 0) + ?,
                fault_layer = ?,
                failure_reason = ?,
                last_checked_at = ?,
                consecutive_failures = consecutive_failures + 1
            WHERE id = ?
          `).run(Math.round(responseTimeMs), interruptionCount, faultLayer, String(body.errorMessage || '').slice(0, 180), now, itemId);
        }
      }
    }
    res.json({ ok: true });
  });

  // --- OWNER STUDIO: WORLDWIDE MEDIA AUDIT & CONNECTION MANAGER ---
  app.get('/api/owner/audit-summary', requireMod, (_req: Request, res: Response) => {
    res.json(computeMediaAuditSummary(db));
  });

  app.get('/api/owner/audit-items', requireMod, (req: Request, res: Response) => {
    const domain = typeof req.query.domain === 'string' ? req.query.domain : 'all';
    const auditStatus = typeof req.query.auditStatus === 'string' ? req.query.auditStatus : 'all';
    const country = typeof req.query.country === 'string' ? req.query.country.trim() : 'all';
    const provider = typeof req.query.provider === 'string' ? req.query.provider.trim() : 'all';
    const missingLogo = req.query.missingLogo === 'true';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(Math.max(Number(req.query.limit || 25), 5), 60);

    const where: string[] = ['is_active = 1'];
    const args: (string | number)[] = [];
    if (domain !== 'all') {
      where.push('domain = ?');
      args.push(domain);
    }
    if (auditStatus !== 'all' && VALID_AUDIT_STATUSES.has(auditStatus as MediaAuditStatus)) {
      where.push('audit_status = ?');
      args.push(auditStatus);
    }
    if (country && country !== 'all') {
      where.push('LOWER(country) = LOWER(?)');
      args.push(country);
    }
    if (provider && provider !== 'all') {
      where.push('LOWER(source_provider) LIKE ?');
      args.push(`%${provider.toLowerCase()}%`);
    }
    if (missingLogo) {
      where.push("(thumbnail_url = '' OR thumbnail_url IS NULL)");
    }
    if (q) {
      const like = `%${q}%`;
      where.push('(LOWER(title) LIKE ? OR LOWER(country) LIKE ? OR LOWER(source_provider) LIKE ? OR LOWER(playback_url) LIKE ?)');
      args.push(like, like, like, like);
    }

    const whereSql = where.join(' AND ');
    const total = (db.prepare(`SELECT COUNT(*) AS cnt FROM universe_items WHERE ${whereSql}`).get(...args) as { cnt: number }).cnt;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    const rows = db
      .prepare(`SELECT * FROM universe_items WHERE ${whereSql} ORDER BY CASE audit_status WHEN 'STREAM_ERROR' THEN 0 WHEN 'OFFLINE' THEN 1 WHEN 'UNDER_INVESTIGATION' THEN 2 WHEN 'DUPLICATE' THEN 3 ELSE 4 END, updated_at DESC LIMIT ? OFFSET ?`)
      .all(...args, limit, offset) as Record<string, unknown>[];

    res.json({
      items: rows.map(mapUniverseRow),
      total,
      page: safePage,
      limit,
      totalPages,
    });
  });

  app.post('/api/owner/audit/run', requireAdmin, async (req: Request, res: Response) => {
    const authReq = req as AuthedRequest;
    const body = (req.body || {}) as {
      scope?: 'all' | 'tv' | 'radio' | 'movie' | 'sports' | 'music' | 'untested_only';
      limit?: number;
      concurrency?: number;
      timeoutMs?: number;
      repairLogos?: boolean;
      includeWebsites?: boolean;
    };
    const allowedScopes = new Set(['all', 'tv', 'radio', 'movie', 'sports', 'music', 'untested_only']);
    const scope = allowedScopes.has(String(body.scope || 'all')) ? body.scope! : 'all';

    const run = await runFullDirectoryAudit(db, {
      scope,
      limit: Math.min(Math.max(Number(body.limit || 250), 10), 2500),
      concurrency: Math.min(Math.max(Number(body.concurrency || 24), 4), 40),
      timeoutMs: Math.min(Math.max(Number(body.timeoutMs || 4200), 1500), 10000),
      repairLogos: Boolean(body.repairLogos),
      includeWebsites: Boolean(body.includeWebsites),
    });
    invalidateUniverseCache();
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'media_audit_run',
      targetType: 'universe_audit',
      targetId: run.id,
      detail: `Scope=${run.scope} checked=${run.checkedCount} verified=${run.verifiedCount} offline=${run.offlineCount} error=${run.errorCount}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ run, summary: computeMediaAuditSummary(db) });
  });

  app.post('/api/owner/audit/detect-duplicates', requireEditor, (req: Request, res: Response) => {
    const authReq = req as AuthedRequest;
    const result = detectAndMarkDuplicates(db);
    invalidateUniverseCache();
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'media_detect_duplicates',
      targetType: 'universe_audit',
      targetId: 'duplicates',
      detail: `Groups=${result.duplicateGroups} marked=${result.markedDuplicates}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ...result, summary: computeMediaAuditSummary(db) });
  });

  app.post('/api/owner/audit/repair-logos', requireEditor, async (req: Request, res: Response) => {
    const authReq = req as AuthedRequest;
    const result = await repairTvLogosFromIptvOrg(db);
    invalidateUniverseCache();
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'media_repair_logos',
      targetType: 'universe_audit',
      targetId: 'tv-logos',
      detail: `Indexed=${result.logosIndexed} applied=${result.logosApplied}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ...result, summary: computeMediaAuditSummary(db) });
  });

  app.patch('/api/owner/audit/items/:id', requireEditor, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT id FROM universe_items WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Directory item not found.' });
      return;
    }
    const body = (req.body || {}) as {
      title?: string;
      country?: string;
      summary?: string;
      thumbnailUrl?: string;
      playbackUrl?: string;
      sourceUrl?: string;
      auditStatus?: string;
      embedAllowed?: boolean;
      isActive?: boolean;
    };

    if (body.thumbnailUrl && !isSafeHttpUrl(body.thumbnailUrl)) {
      res.status(400).json({ error: 'Invalid logo URL (must use http/https).' });
      return;
    }
    if (body.playbackUrl && !isSafeHttpUrl(body.playbackUrl)) {
      res.status(400).json({ error: 'Invalid stream URL (must use http/https).' });
      return;
    }
    if (body.sourceUrl && !isSafeHttpUrl(body.sourceUrl)) {
      res.status(400).json({ error: 'Invalid official website URL (must use http/https).' });
      return;
    }

    const updates: string[] = [];
    const params: (string | number | null)[] = [];
    if (typeof body.title === 'string' && body.title.trim()) {
      updates.push('title = ?');
      params.push(body.title.trim().slice(0, 220));
    }
    if (typeof body.country === 'string' && body.country.trim()) {
      const c = body.country.trim().slice(0, 80);
      updates.push('country = ?', 'region = ?');
      params.push(c, inferRegionFromCountry(c));
    }
    if (typeof body.summary === 'string') {
      updates.push('summary = ?');
      params.push(body.summary.trim().slice(0, 420));
    }
    if (typeof body.thumbnailUrl === 'string') {
      updates.push('thumbnail_url = ?');
      params.push(body.thumbnailUrl.trim());
    }
    if (typeof body.playbackUrl === 'string') {
      updates.push('playback_url = ?', 'is_playable = ?');
      params.push(body.playbackUrl.trim(), body.playbackUrl.trim() ? 1 : 0);
    }
    if (typeof body.sourceUrl === 'string' && body.sourceUrl.trim()) {
      updates.push('source_url = ?');
      params.push(body.sourceUrl.trim());
    }
    if (body.auditStatus && VALID_AUDIT_STATUSES.has(body.auditStatus as MediaAuditStatus)) {
      updates.push('audit_status = ?');
      params.push(body.auditStatus);
      if (body.auditStatus === 'VERIFIED_WORKING') {
        updates.push("stream_health = 'verified'", 'last_verified_at = ?', 'is_playable = 1', "fault_layer = ''");
        params.push(new Date().toISOString());
      } else if (body.auditStatus === 'OFFLINE') {
        updates.push("stream_health = 'retired'", 'is_playable = 0');
      } else if (body.auditStatus === 'DUPLICATE') {
        updates.push("stream_health = 'duplicate'");
      } else if (body.auditStatus === 'STREAM_ERROR') {
        updates.push("stream_health = 'failed'", 'is_playable = 0');
      }
    }
    if (typeof body.embedAllowed === 'boolean') {
      updates.push('embed_allowed = ?');
      params.push(body.embedAllowed ? 1 : 0);
    }
    if (typeof body.isActive === 'boolean') {
      updates.push('is_active = ?');
      params.push(body.isActive ? 1 : 0);
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No valid fields provided for update.' });
      return;
    }

    updates.push('updated_at = ?');
    params.push(new Date().toISOString(), id);
    db.prepare(`UPDATE universe_items SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    invalidateUniverseCache();

    const authReq = req as AuthedRequest;
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'media_item_repair',
      targetType: 'universe_item',
      targetId: id,
      detail: `Updated fields: ${updates.length - 1}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });

    const updated = db.prepare('SELECT * FROM universe_items WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ item: mapUniverseRow(updated) });
  });

  app.delete('/api/owner/audit/items/:id', guards.requireOwner, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT title FROM universe_items WHERE id = ?').get(id) as { title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Directory item not found.' });
      return;
    }
    db.prepare('DELETE FROM universe_items WHERE id = ?').run(id);
    invalidateUniverseCache();
    const authReq = req as AuthedRequest;
    recordAuditLog(db, {
      actorId: authReq.authUser!.uid,
      actorRole: authReq.authUser!.role,
      action: 'media_item_delete',
      targetType: 'universe_item',
      targetId: id,
      detail: `Deleted: ${existing.title.slice(0, 80)}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true, id });
  });
}

