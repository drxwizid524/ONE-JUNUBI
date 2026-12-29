import type { DatabaseSync } from 'node:sqlite';
import type { CountryDirectoryEntry, ProviderRegistryRecord, SportsFixture, UniverseDomain, UniverseItem } from '../shared/types.ts';
import { classifyUniverseItem, computeUniverseDedupeKey } from '../shared/universeUtils.ts';
import { seedBeinSportsDirectory } from './beinDirectory.ts';
import { seedOfficialPlatforms } from './officialServicesSeed.ts';
import { seedSouthSudanMediaDirectory } from './southSudanSeed.ts';

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function initUniverseSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS providers (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      adapter_type TEXT NOT NULL,
      domain TEXT NOT NULL,
      base_url TEXT NOT NULL,
      requires_key INTEGER NOT NULL DEFAULT 0,
      key_env_vars_json TEXT NOT NULL DEFAULT '[]',
      is_enabled INTEGER NOT NULL DEFAULT 1,
      is_approved INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'connected',
      last_sync_at TEXT,
      last_error TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      items_indexed INTEGER NOT NULL DEFAULT 0,
      quota_used INTEGER NOT NULL DEFAULT 0,
      quota_limit INTEGER NOT NULL DEFAULT 1000
    );

    CREATE TABLE IF NOT EXISTS provider_secrets (
      provider_slug TEXT PRIMARY KEY,
      encrypted_payload TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS universe_items (
      id TEXT PRIMARY KEY,
      external_id TEXT NOT NULL DEFAULT '',
      dedup_hash TEXT UNIQUE NOT NULL,
      domain TEXT NOT NULL,
      media_type TEXT NOT NULL DEFAULT '',
      content_format TEXT NOT NULL DEFAULT '',
      genres_json TEXT NOT NULL DEFAULT '[]',
      release_year INTEGER,
      age_rating TEXT NOT NULL DEFAULT 'All Audiences',
      cast_or_director TEXT NOT NULL DEFAULT '',
      sub_category TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      title_ar TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      summary_ar TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT 'international',
      country TEXT NOT NULL DEFAULT 'International',
      country_ar TEXT NOT NULL DEFAULT 'دولي',
      language TEXT NOT NULL DEFAULT 'English',
      creator_or_publisher TEXT NOT NULL DEFAULT '',
      source_provider TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '',
      playback_url TEXT NOT NULL DEFAULT '',
      youtube_id TEXT NOT NULL DEFAULT '',
      playback_kind TEXT NOT NULL DEFAULT 'external',
      is_playable INTEGER NOT NULL DEFAULT 0,
      is_live INTEGER NOT NULL DEFAULT 0,
      stream_health TEXT NOT NULL DEFAULT 'external_only',
      last_checked_at TEXT,
      thumbnail_url TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL,
      event_date TEXT NOT NULL DEFAULT '',
      location_text TEXT NOT NULL DEFAULT '',
      watch_providers_json TEXT NOT NULL DEFAULT '[]',
      metric_label TEXT NOT NULL DEFAULT '',
      metric_value INTEGER,
      is_trending INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_approved INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS artists (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      stage_name TEXT NOT NULL,
      role_type TEXT NOT NULL DEFAULT 'musician',
      country TEXT NOT NULL DEFAULT 'South Sudan',
      region TEXT NOT NULL DEFAULT 'south_sudan',
      bio TEXT NOT NULL DEFAULT '',
      bio_ar TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      social_links_json TEXT NOT NULL DEFAULT '{}',
      latest_release TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'candidate_unverified',
      category_tags_json TEXT NOT NULL DEFAULT '[]',
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS series_episodes (
      id TEXT PRIMARY KEY,
      series_id TEXT NOT NULL,
      external_id TEXT NOT NULL DEFAULT '',
      season_number INTEGER NOT NULL DEFAULT 1,
      episode_number INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      air_date TEXT NOT NULL DEFAULT '',
      runtime_minutes INTEGER,
      summary TEXT NOT NULL DEFAULT '',
      stream_or_source_url TEXT NOT NULL DEFAULT '',
      playback_kind TEXT NOT NULL DEFAULT 'external',
      thumbnail_url TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE (series_id, season_number, episode_number)
    );

    CREATE TABLE IF NOT EXISTS company_social_accounts (
      id TEXT PRIMARY KEY,
      platform TEXT UNIQUE NOT NULL,
      handle TEXT NOT NULL,
      display_name TEXT NOT NULL,
      official_url TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      connection_status TEXT NOT NULL DEFAULT 'awaiting_oauth_app',
      sync_error TEXT NOT NULL DEFAULT '',
      last_sync_at TEXT,
      items_synced INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS company_social_posts (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      account_id TEXT NOT NULL,
      external_id TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Company Updates',
      title TEXT NOT NULL,
      title_ar TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      summary_ar TEXT NOT NULL DEFAULT '',
      media_url TEXT NOT NULL DEFAULT '',
      playback_url TEXT NOT NULL DEFAULT '',
      youtube_id TEXT NOT NULL DEFAULT '',
      thumbnail_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'published',
      is_featured INTEGER NOT NULL DEFAULT 0,
      published_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      domain TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sports_fixtures (
      id TEXT PRIMARY KEY,
      external_id TEXT UNIQUE NOT NULL,
      sport TEXT NOT NULL,
      league_slug TEXT NOT NULL,
      league_name TEXT NOT NULL,
      region TEXT NOT NULL DEFAULT 'international',
      country TEXT NOT NULL DEFAULT 'International',
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_score TEXT NOT NULL DEFAULT '-',
      away_score TEXT NOT NULL DEFAULT '-',
      status TEXT NOT NULL DEFAULT 'scheduled',
      status_detail TEXT NOT NULL DEFAULT '',
      kickoff_at TEXT NOT NULL,
      venue TEXT NOT NULL DEFAULT '',
      broadcaster_name TEXT NOT NULL DEFAULT '',
      broadcaster_url TEXT NOT NULL DEFAULT '',
      is_stream_available INTEGER NOT NULL DEFAULT 0,
      source_provider TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sports_standings (
      id TEXT PRIMARY KEY,
      league_slug TEXT NOT NULL,
      league_name TEXT NOT NULL,
      region TEXT NOT NULL DEFAULT 'international',
      country TEXT NOT NULL DEFAULT 'International',
      rank INTEGER NOT NULL,
      team_name TEXT NOT NULL,
      team_logo TEXT NOT NULL DEFAULT '',
      played INTEGER NOT NULL DEFAULT 0,
      won INTEGER NOT NULL DEFAULT 0,
      drawn INTEGER NOT NULL DEFAULT 0,
      lost INTEGER NOT NULL DEFAULT 0,
      goals_for INTEGER NOT NULL DEFAULT 0,
      goals_against INTEGER NOT NULL DEFAULT 0,
      goal_diff INTEGER NOT NULL DEFAULT 0,
      points INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id TEXT PRIMARY KEY,
      provider_slug TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL,
      status TEXT NOT NULL,
      fetched_count INTEGER NOT NULL DEFAULT 0,
      inserted_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      deduped_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS country_directories (
      code TEXT PRIMARY KEY,
      name_en TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      region TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      featured_order INTEGER NOT NULL DEFAULT 50
    );
    CREATE TABLE IF NOT EXISTS provider_health_stats (
      provider_slug TEXT PRIMARY KEY,
      avg_response_time_ms INTEGER,
      last_response_time_ms INTEGER,
      total_checks INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      failure_count INTEGER NOT NULL DEFAULT 0,
      timeout_ms INTEGER NOT NULL DEFAULT 8000,
      cooldown_until TEXT,
      last_success_at TEXT,
      last_error_at TEXT,
      last_error_message TEXT NOT NULL DEFAULT '',
      fault_layer TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_audit_runs (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL DEFAULT 'all',
      checked_count INTEGER NOT NULL DEFAULT 0,
      verified_count INTEGER NOT NULL DEFAULT 0,
      website_only_count INTEGER NOT NULL DEFAULT 0,
      external_required_count INTEGER NOT NULL DEFAULT 0,
      unavailable_count INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      offline_count INTEGER NOT NULL DEFAULT 0,
      duplicates_detected INTEGER NOT NULL DEFAULT 0,
      logos_repaired INTEGER NOT NULL DEFAULT 0,
      avg_response_time_ms INTEGER,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL
    );
  `);

  // Safe migrations for existing production SQLite files
  ensureColumn(db, 'universe_items', 'media_type', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'universe_items', 'content_format', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'universe_items', 'genres_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'universe_items', 'release_year', 'INTEGER');
  ensureColumn(db, 'universe_items', 'age_rating', "TEXT NOT NULL DEFAULT 'All Audiences'");
  ensureColumn(db, 'universe_items', 'cast_or_director', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'universe_items', 'failure_reason', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'universe_items', 'alternative_stream_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'universe_items', 'subtitles_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'universe_items', 'is_downloadable', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'universe_items', 'audit_status', "TEXT NOT NULL DEFAULT 'UNDER_INVESTIGATION'");
  ensureColumn(db, 'universe_items', 'response_time_ms', 'INTEGER');
  ensureColumn(db, 'universe_items', 'embed_allowed', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'universe_items', 'fault_layer', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'universe_items', 'consecutive_failures', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'universe_items', 'last_verified_at', 'TEXT');
  ensureColumn(db, 'universe_items', 'duplicate_of_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'universe_items', 'official_website_status', "TEXT NOT NULL DEFAULT 'untested'");
  ensureColumn(db, 'universe_items', 'startup_time_ms', 'INTEGER');
  ensureColumn(db, 'universe_items', 'interruption_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'provider_health_stats', 'avg_startup_time_ms', 'INTEGER');
  ensureColumn(db, 'provider_health_stats', 'last_startup_time_ms', 'INTEGER');
  ensureColumn(db, 'provider_health_stats', 'interruption_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'provider_health_stats', 'playback_samples_count', 'INTEGER NOT NULL DEFAULT 0');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_universe_domain ON universe_items(domain, is_active, is_approved);
    CREATE INDEX IF NOT EXISTS idx_universe_mediatype ON universe_items(media_type, content_format, is_active);
    CREATE INDEX IF NOT EXISTS idx_universe_region ON universe_items(region, country, domain);
    CREATE INDEX IF NOT EXISTS idx_universe_trending ON universe_items(is_trending, domain, published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_universe_published ON universe_items(published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_universe_audit_status ON universe_items(domain, audit_status, is_active);
    CREATE INDEX IF NOT EXISTS idx_universe_playable_health ON universe_items(domain, is_playable, stream_health);
    CREATE INDEX IF NOT EXISTS idx_universe_country_lower ON universe_items(LOWER(country));
    CREATE INDEX IF NOT EXISTS idx_universe_dup ON universe_items(domain, LOWER(TRIM(title)), LOWER(TRIM(country)));
    CREATE INDEX IF NOT EXISTS idx_sports_league ON sports_fixtures(sport, league_slug, status, kickoff_at);
    CREATE INDEX IF NOT EXISTS idx_standings_league ON sports_standings(league_slug, rank);
    CREATE INDEX IF NOT EXISTS idx_series_episodes ON series_episodes(series_id, season_number, episode_number);
    CREATE INDEX IF NOT EXISTS idx_artists_country ON artists(region, country, verification_status);
    CREATE INDEX IF NOT EXISTS idx_analytics_created ON analytics_events(event_type, domain, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_runs_finished ON media_audit_runs(finished_at DESC);
  `);
}

export function seedUniverseDefaults(db: DatabaseSync): void {
  const now = new Date().toISOString();

  const providersSeed: Omit<ProviderRegistryRecord, 'hasStoredSecret' | 'secretHint'>[] = [
    {
      slug: 'radio-browser',
      name: 'Radio Browser Global Directory',
      adapterType: 'radio_directory_api',
      domain: 'radio',
      baseUrl: 'https://de1.api.radio-browser.info/json',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 5000,
    },
    {
      slug: 'iptv-org-tv',
      name: 'Worldwide Public TV Directory',
      adapterType: 'tv_directory_api',
      domain: 'tv',
      baseUrl: 'https://iptv-org.github.io/api',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 2000,
    },
    {
      slug: 'global-news-rss',
      name: 'BBC · Al Jazeera · DW · France 24 · South Sudan RSS',
      adapterType: 'rss_news',
      domain: 'news',
      baseUrl: 'https://feeds.bbci.co.uk/news/world/rss.xml',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 5000,
    },
    {
      slug: 'gdelt-doc',
      name: 'GDELT Global World & Events Index',
      adapterType: 'gdelt_api',
      domain: 'multi',
      baseUrl: 'https://api.gdeltproject.org/api/v2/doc/doc',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 2000,
    },
    {
      slug: 'espn-sports',
      name: 'ESPN Global Football & Multi-Sport Scoreboards',
      adapterType: 'espn_scoreboard',
      domain: 'football',
      baseUrl: 'https://site.api.espn.com/apis/site/v2/sports',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 4000,
    },
    {
      slug: 'thesportsdb',
      name: 'TheSportsDB International Competitions',
      adapterType: 'thesportsdb_api',
      domain: 'sports',
      baseUrl: 'https://www.thesportsdb.com/api/v1/json/3',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 2000,
    },
    {
      slug: 'itunes-discovery',
      name: 'Apple Music, Podcasts & Cinema Catalogue',
      adapterType: 'itunes_search',
      domain: 'multi',
      baseUrl: 'https://itunes.apple.com/search',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 3000,
    },
    {
      slug: 'tvmaze-series',
      name: 'TVMaze International Series & Drama',
      adapterType: 'tvmaze_api',
      domain: 'series',
      baseUrl: 'https://api.tvmaze.com',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 2000,
    },
    {
      slug: 'archive-cinema',
      name: 'Internet Archive Public-Domain Cinema & Classics',
      adapterType: 'archive_cinema',
      domain: 'movie',
      baseUrl: 'https://archive.org/advancedsearch.php',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 2000,
    },
    {
      slug: 'youtube-rss',
      name: 'YouTube Official Channels Feed',
      adapterType: 'youtube_feeds',
      domain: 'video',
      baseUrl: 'https://www.youtube.com/feeds/videos.xml',
      requiresKey: false,
      keyEnvVars: ['YOUTUBE_API_KEY'],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 10000,
    },
    {
      slug: 'tech-science-feeds',
      name: 'NASA · MIT Tech · Robotics & AI Index',
      adapterType: 'tech_rss',
      domain: 'tech',
      baseUrl: 'https://www.nasa.gov/rss/dyn/breaking_news.rss',
      requiresKey: false,
      keyEnvVars: [],
      isEnabled: true,
      isApproved: true,
      status: 'connected',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 2000,
    },
    {
      slug: 'tmdb',
      name: 'TMDB Global Movies & Drama Catalogue',
      adapterType: 'tmdb_api',
      domain: 'movie',
      baseUrl: 'https://api.themoviedb.org/3',
      requiresKey: true,
      keyEnvVars: ['TMDB_API_KEY'],
      isEnabled: true,
      isApproved: true,
      status: 'awaiting_key',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 10000,
    },
    {
      slug: 'football-data',
      name: 'Football-Data.org Licensed Competition API',
      adapterType: 'football_data_api',
      domain: 'football',
      baseUrl: 'https://api.football-data.org/v4',
      requiresKey: true,
      keyEnvVars: ['FOOTBALL_DATA_API_KEY'],
      isEnabled: true,
      isApproved: true,
      status: 'awaiting_key',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 5000,
    },
    {
      slug: 'spotify-catalogue',
      name: 'Spotify Music & Podcast Discovery',
      adapterType: 'spotify_api',
      domain: 'music',
      baseUrl: 'https://api.spotify.com/v1',
      requiresKey: true,
      keyEnvVars: ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'],
      isEnabled: true,
      isApproved: true,
      status: 'awaiting_key',
      lastSyncAt: null,
      lastError: null,
      retryCount: 0,
      itemsIndexed: 0,
      quotaUsed: 0,
      quotaLimit: 10000,
    },
  ];

  const insertProv = db.prepare(`
    INSERT OR IGNORE INTO providers (
      slug, name, adapter_type, domain, base_url, requires_key, key_env_vars_json,
      is_enabled, is_approved, status, last_sync_at, last_error, retry_count,
      items_indexed, quota_used, quota_limit
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const p of providersSeed) {
    insertProv.run(
      p.slug, p.name, p.adapterType, p.domain, p.baseUrl,
      p.requiresKey ? 1 : 0, JSON.stringify(p.keyEnvVars),
      p.isEnabled ? 1 : 0, p.isApproved ? 1 : 0, p.status,
      p.lastSyncAt, p.lastError, p.retryCount, p.itemsIndexed, p.quotaUsed, p.quotaLimit,
    );
  }

  const countriesSeed: CountryDirectoryEntry[] = [
    { code: 'SS', nameEn: 'South Sudan', nameAr: 'جنوب السودان', region: 'south_sudan', isActive: true, featuredOrder: 1 },
    { code: 'SD', nameEn: 'Sudan', nameAr: 'السودان', region: 'arabic', isActive: true, featuredOrder: 2 },
    { code: 'EG', nameEn: 'Egypt', nameAr: 'مصر', region: 'arabic', isActive: true, featuredOrder: 3 },
    { code: 'UG', nameEn: 'Uganda', nameAr: 'أوغندا', region: 'africa', isActive: true, featuredOrder: 4 },
    { code: 'KE', nameEn: 'Kenya', nameAr: 'كينيا', region: 'africa', isActive: true, featuredOrder: 5 },
    { code: 'TZ', nameEn: 'Tanzania', nameAr: 'تنزانيا', region: 'africa', isActive: true, featuredOrder: 6 },
    { code: 'NG', nameEn: 'Nigeria', nameAr: 'نيجيريا', region: 'africa', isActive: true, featuredOrder: 7 },
    { code: 'GH', nameEn: 'Ghana', nameAr: 'غانا', region: 'africa', isActive: true, featuredOrder: 8 },
    { code: 'SN', nameEn: 'Senegal', nameAr: 'السنغال', region: 'africa', isActive: true, featuredOrder: 9 },
    { code: 'CM', nameEn: 'Cameroon', nameAr: 'الكاميرون', region: 'africa', isActive: true, featuredOrder: 10 },
    { code: 'BI', nameEn: 'Burundi', nameAr: 'بوروندي', region: 'africa', isActive: true, featuredOrder: 11 },
    { code: 'CD', nameEn: 'DR Congo', nameAr: 'الكونغو الديمقراطية', region: 'africa', isActive: true, featuredOrder: 12 },
    { code: 'ZA', nameEn: 'South Africa', nameAr: 'جنوب أفريقيا', region: 'africa', isActive: true, featuredOrder: 13 },
    { code: 'ET', nameEn: 'Ethiopia', nameAr: 'إثيوبيا', region: 'africa', isActive: true, featuredOrder: 14 },
    { code: 'QA', nameEn: 'Qatar', nameAr: 'قطر', region: 'arabic', isActive: true, featuredOrder: 15 },
    { code: 'SA', nameEn: 'Saudi Arabia', nameAr: 'المملكة العربية السعودية', region: 'arabic', isActive: true, featuredOrder: 16 },
    { code: 'AE', nameEn: 'United Arab Emirates', nameAr: 'الإمارات العربية المتحدة', region: 'arabic', isActive: true, featuredOrder: 17 },
    { code: 'GB', nameEn: 'United Kingdom', nameAr: 'المملكة المتحدة', region: 'europe', isActive: true, featuredOrder: 18 },
    { code: 'FR', nameEn: 'France', nameAr: 'فرنسا', region: 'europe', isActive: true, featuredOrder: 19 },
    { code: 'DE', nameEn: 'Germany', nameAr: 'ألمانيا', region: 'europe', isActive: true, featuredOrder: 20 },
    { code: 'US', nameEn: 'United States', nameAr: 'الولايات المتحدة', region: 'north_america', isActive: true, featuredOrder: 21 },
    { code: 'CA', nameEn: 'Canada', nameAr: 'كندا', region: 'north_america', isActive: true, featuredOrder: 22 },
    { code: 'BR', nameEn: 'Brazil', nameAr: 'البرازيل', region: 'south_america', isActive: true, featuredOrder: 23 },
    { code: 'IN', nameEn: 'India', nameAr: 'الهند', region: 'asia', isActive: true, featuredOrder: 24 },
    { code: 'CN', nameEn: 'China', nameAr: 'الصين', region: 'asia', isActive: true, featuredOrder: 25 },
    { code: 'JP', nameEn: 'Japan', nameAr: 'اليابان', region: 'asia', isActive: true, featuredOrder: 26 },
    { code: 'KR', nameEn: 'South Korea', nameAr: 'كوريا الجنوبية', region: 'asia', isActive: true, featuredOrder: 27 },
    { code: 'MA', nameEn: 'Morocco', nameAr: 'المغرب', region: 'arabic', isActive: true, featuredOrder: 28 },
    { code: 'TN', nameEn: 'Tunisia', nameAr: 'تونس', region: 'arabic', isActive: true, featuredOrder: 29 },
    { code: 'DZ', nameEn: 'Algeria', nameAr: 'الجزائر', region: 'arabic', isActive: true, featuredOrder: 30 },
    { code: 'JO', nameEn: 'Jordan', nameAr: 'الأردن', region: 'arabic', isActive: true, featuredOrder: 31 },
    { code: 'LB', nameEn: 'Lebanon', nameAr: 'لبنان', region: 'arabic', isActive: true, featuredOrder: 32 },
    { code: 'RW', nameEn: 'Rwanda', nameAr: 'رواندا', region: 'africa', isActive: true, featuredOrder: 33 },
    { code: 'ES', nameEn: 'Spain', nameAr: 'إسبانيا', region: 'europe', isActive: true, featuredOrder: 34 },
    { code: 'IT', nameEn: 'Italy', nameAr: 'إيطاليا', region: 'europe', isActive: true, featuredOrder: 35 },
    { code: 'MX', nameEn: 'Mexico', nameAr: 'المكسيك', region: 'north_america', isActive: true, featuredOrder: 36 },
    { code: 'AR', nameEn: 'Argentina', nameAr: 'الأرجنتين', region: 'south_america', isActive: true, featuredOrder: 37 },
    { code: 'CL', nameEn: 'Chile', nameAr: 'تشيلي', region: 'south_america', isActive: true, featuredOrder: 38 },
    { code: 'AU', nameEn: 'Australia', nameAr: 'أستراليا', region: 'oceania', isActive: true, featuredOrder: 39 },
  ];

  const insertCountry = db.prepare(`
    INSERT OR IGNORE INTO country_directories (code, name_en, name_ar, region, is_active, featured_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const c of countriesSeed) {
    insertCountry.run(c.code, c.nameEn, c.nameAr, c.region, c.isActive ? 1 : 0, c.featuredOrder);
  }

  // Only seed baseline verified universe entries once if table is empty
  const existingCount = (db.prepare('SELECT COUNT(*) AS cnt FROM universe_items').get() as { cnt: number }).cnt;
  if (existingCount === 0) {
    const baselineItems: Omit<UniverseItem, 'id' | 'dedupHash' | 'createdAt' | 'updatedAt'>[] = [
      // Technology & Future
      {
        externalId: 'tech-nasa-mars-ai',
        domain: 'tech',
        subCategory: 'Space & Satellites',
        title: 'NASA Earth & Orbital Science Public Telemetry Portal',
        titleAr: 'بوابة علوم الأرض والفضاء والأقمار الصناعية — ناسا',
        summary: 'Official NASA mission dispatches, orbital satellite research, and aerospace engineering coverage.',
        summaryAr: 'التقارير الرسمية لمهمات الفضاء والأقمار الصناعية والهندسة الفضائية من وكالة ناسا.',
        region: 'north_america',
        country: 'United States',
        countryAr: 'الولايات المتحدة',
        language: 'English',
        creatorOrPublisher: 'NASA Science',
        sourceProvider: 'NASA Official',
        sourceUrl: 'https://plus.nasa.gov/',
        playbackUrl: 'https://www.youtube.com/watch?v=21X5lGlDOfg',
        youtubeId: '21X5lGlDOfg',
        playbackKind: 'youtube',
        isPlayable: true,
        isLive: true,
        streamHealth: 'verified',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '',
        locationText: 'Global Orbit',
        watchProviders: ['NASA+ Official', 'ONE JUNUBI Unified Player'],
        metricLabel: 'Official Feed',
        metricValue: null,
        isTrending: true,
        isFeatured: true,
        isApproved: true,
        isActive: true,
      },
      {
        externalId: 'tech-boston-robotics',
        domain: 'tech',
        subCategory: 'Robots & Humanoid Robots',
        title: 'Humanoid Robotics & Autonomous Systems Engineering Directory',
        titleAr: 'الروبوتات البشرية والأنظمة الذاتية والهندسة المتقدمة',
        summary: 'Official manufacturer documentation on bipedal humanoid robots, industrial automation, and AI locomotion.',
        summaryAr: 'معلومات المصنعين الرسميين حول الروبوتات البشرية والأتمتة الصناعية والذكاء الاصطناعي.',
        region: 'international',
        country: 'United States',
        countryAr: 'الولايات المتحدة',
        language: 'English',
        creatorOrPublisher: 'Boston Dynamics Research',
        sourceProvider: 'Official Manufacturer Directory',
        sourceUrl: 'https://bostondynamics.com/',
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '',
        locationText: 'Waltham, MA',
        watchProviders: ['Official Manufacturer Site'],
        metricLabel: 'Manufacturer Spec',
        metricValue: null,
        isTrending: true,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      },
      {
        externalId: 'tech-deepmind-ai',
        domain: 'tech',
        subCategory: 'Artificial Intelligence',
        title: 'Frontier Artificial Intelligence, Medical Biotech & Scientific Computing',
        titleAr: 'الذكاء الاصطناعي المتقدم والتقنية الطبية والحوسبة العلمية',
        summary: 'Peer-reviewed AI research covering protein folding, medical diagnostics, robotics, and clean energy.',
        summaryAr: 'أبحاث الذكاء الاصطناعي في الطب الحيوي والروبوتات والطاقة النظيفة.',
        region: 'europe',
        country: 'United Kingdom',
        countryAr: 'المملكة المتحدة',
        language: 'English',
        creatorOrPublisher: 'Google DeepMind Research',
        sourceProvider: 'Official Research Portal',
        sourceUrl: 'https://deepmind.google/research/',
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '',
        locationText: 'London, UK',
        watchProviders: ['DeepMind Research'],
        metricLabel: 'Research Archive',
        metricValue: null,
        isTrending: true,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      },
      {
        externalId: 'tech-ev-mobility',
        domain: 'tech',
        subCategory: 'Electric Vehicles & Computing',
        title: 'Electric Mobility, Next-Gen Semiconductors & Mobile Hardware',
        titleAr: 'المركبات الكهربائية وأشباه الموصلات والهواتف الذكية',
        summary: 'Official engineering coverage on solid-state EV batteries, ARM silicon architecture, and mobile telecommunications.',
        summaryAr: 'متابعة هندسية رسمية لبطاريات السيارات الكهربائية والمعالجات الحديثة والاتصالات.',
        region: 'asia',
        country: 'China',
        countryAr: 'الصين',
        language: 'English',
        creatorOrPublisher: 'Global Mobility & Silicon Desk',
        sourceProvider: 'ITU / Tech Standards',
        sourceUrl: 'https://www.itu.int/',
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '',
        locationText: 'International',
        watchProviders: ['ITU Official Portal'],
        metricLabel: 'Standards Index',
        metricValue: null,
        isTrending: false,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      },
      // Business, Startups & Events
      {
        externalId: 'biz-afcfta-africa',
        domain: 'business',
        subCategory: 'African Business & Startups',
        title: 'African Continental Free Trade Area (AfCFTA) & Startup Ecosystem',
        titleAr: 'منطقة التجارة الحرة القارية الأفريقية ومنظومة الشركات الناشئة',
        summary: 'Cross-border African commerce, East African logistics corridors, fintech startups, and digital trade.',
        summaryAr: 'التجارة البينية الأفريقية وممرات الأعمال في شرق أفريقيا والشركات الناشئة والتقنية المالية.',
        region: 'africa',
        country: 'Ghana',
        countryAr: 'غانا',
        language: 'English',
        creatorOrPublisher: 'AfCFTA Secretariat',
        sourceProvider: 'Official African Trade Portal',
        sourceUrl: 'https://au-afcfta.org/',
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '',
        locationText: 'Accra · East Africa',
        watchProviders: ['AfCFTA Official'],
        metricLabel: 'Regional Trade',
        metricValue: null,
        isTrending: true,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      },
      {
        externalId: 'biz-south-sudan-chamber',
        domain: 'business',
        subCategory: 'Entrepreneurship & Commerce',
        title: 'East Africa & South Sudan Enterprise, Telecom & E-Commerce Hub',
        titleAr: 'أعمال جنوب السودان وشرق أفريقيا والتجارة الإلكترونية والاتصالات',
        summary: 'Regional business directory covering agriculture, digital payments, energy infrastructure, and entrepreneurship in Juba and Kampala.',
        summaryAr: 'دليل الأعمال الإقليمي للزراعة والدفع الرقمي والبنية التحتية وريادة الأعمال.',
        region: 'south_sudan',
        country: 'South Sudan',
        countryAr: 'جنوب السودان',
        language: 'English / Arabic',
        creatorOrPublisher: 'East African Business Council',
        sourceProvider: 'EABC Official',
        sourceUrl: 'https://eabc-online.com/',
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '',
        locationText: 'Juba · Arusha · Kampala',
        watchProviders: ['EABC Official'],
        metricLabel: 'Regional Hub',
        metricValue: null,
        isTrending: true,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      },
      {
        externalId: 'evt-gitex-africa',
        domain: 'event',
        subCategory: 'Technology Exhibitions',
        title: 'GITEX Africa — Continental Technology, AI & Startup Exhibition',
        titleAr: 'معرض جايتكس أفريقيا للتقنية والذكاء الاصطناعي والشركات الناشئة',
        summary: 'Annual Pan-African technology summit connecting global robotics, fintech, cloud, and telecom founders.',
        summaryAr: 'أكبر ملتقى سنوي للتقنية والشركات الناشئة والابتكار الرقمي في القارة الأفريقية.',
        region: 'africa',
        country: 'Morocco',
        countryAr: 'المغرب',
        language: 'English / Arabic / French',
        creatorOrPublisher: 'GITEX Global',
        sourceProvider: 'Official Event Organizer',
        sourceUrl: 'https://www.gitexafrica.com/',
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '2026-04-14',
        locationText: 'Marrakech, Morocco',
        watchProviders: ['Official Event Registration'],
        metricLabel: 'Exhibition',
        metricValue: null,
        isTrending: true,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      },
      {
        externalId: 'evt-afrima-music-awards',
        domain: 'event',
        subCategory: 'Concerts, Festivals & Awards',
        title: 'All Africa Music Awards (AFRIMA) & Continental Cultural Festival',
        titleAr: 'جوائز الموسيقى الأفريقية والمهرجان الثقافي القاري',
        summary: 'Celebrating African music excellence across South Sudan, Uganda, Kenya, Nigeria, Ghana, Tanzania, Congo, and the Diaspora.',
        summaryAr: 'احتفالية الموسيقى الأفريقية من جنوب السودان وشرق وغرب ووسط وجنوب القارة.',
        region: 'africa',
        country: 'Nigeria',
        countryAr: 'نيجيريا',
        language: 'English',
        creatorOrPublisher: 'African Union / AFRIMA',
        sourceProvider: 'Official Cultural Event',
        sourceUrl: 'https://www.afrima.org/',
        playbackUrl: '',
        youtubeId: '',
        playbackKind: 'external',
        isPlayable: false,
        isLive: false,
        streamHealth: 'external_only',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '2026-11-20',
        locationText: 'Lagos / Pan-African',
        watchProviders: ['AFRIMA Official Portal'],
        metricLabel: 'Music Awards',
        metricValue: null,
        isTrending: true,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      },
      // Cinema & Drama Discovery (multi-country)
      {
        externalId: 'mov-open-cosmos',
        domain: 'movie',
        subCategory: 'Open Sci-Fi Feature',
        title: 'Tears of Steel — International Sci-Fi Feature',
        titleAr: 'دموع الفولاذ — فيلم خيال علمي عالمي',
        summary: 'Open-license 4K sci-fi film streaming inside ONE JUNUBI Unified Player.',
        summaryAr: 'فيلم خيال علمي عالي الدقة متاح للعرض المباشر.',
        region: 'europe',
        country: 'Netherlands',
        countryAr: 'هولندا',
        language: 'English',
        creatorOrPublisher: 'Blender Studio',
        sourceProvider: 'Open Cinema Archive',
        sourceUrl: 'https://studio.blender.org/films/tears-of-steel/',
        playbackUrl: 'https://archive.org/download/Tears-of-Steel/tears_of_steel_720p.mp4',
        youtubeId: 'R6MlUcmOul8',
        playbackKind: 'mp4',
        isPlayable: true,
        isLive: false,
        streamHealth: 'verified',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '',
        locationText: 'Amsterdam',
        watchProviders: ['ONE JUNUBI Open Stream', 'Blender Studio'],
        metricLabel: 'Open Cinema',
        metricValue: null,
        isTrending: true,
        isFeatured: true,
        isApproved: true,
        isActive: true,
      },
      // Music & Culture
      {
        externalId: 'mus-nile-collective',
        domain: 'music',
        subCategory: 'South Sudan & East Africa Sound',
        title: 'Nile & East Africa World Rhythm Live Stream',
        titleAr: 'بث موسيقى النيل وشرق أفريقيا المباشر',
        summary: 'Continuous curated world acoustic & diaspora broadcast playable directly in Unified Player.',
        summaryAr: 'بث موسيقي مباشر لإيقاعات النيل وشرق أفريقيا والشتات.',
        region: 'south_sudan',
        country: 'South Sudan',
        countryAr: 'جنوب السودان',
        language: 'Multilingual',
        creatorOrPublisher: 'One Junubi Sound Collective',
        sourceProvider: 'World Sound Stream',
        sourceUrl: 'https://onejunubi.com/',
        playbackUrl: 'https://a6.asurahosting.com:8880/radio.mp3',
        youtubeId: '',
        playbackKind: 'audio',
        isPlayable: true,
        isLive: true,
        streamHealth: 'verified',
        thumbnailUrl: '',
        publishedAt: now,
        eventDate: '',
        locationText: 'Juba · East Africa',
        watchProviders: ['ONE JUNUBI Audio Stream'],
        metricLabel: 'Live Audio',
        metricValue: null,
        isTrending: true,
        isFeatured: false,
        isApproved: true,
        isActive: true,
      },
    ];

    const insertUni = db.prepare(`
      INSERT OR IGNORE INTO universe_items (
        id, external_id, dedup_hash, domain, sub_category, title, title_ar, summary, summary_ar,
        region, country, country_ar, language, creator_or_publisher, source_provider,
        source_url, playback_url, youtube_id, playback_kind, is_playable, is_live,
        stream_health, last_checked_at, thumbnail_url, published_at, event_date,
        location_text, watch_providers_json, metric_label, metric_value,
        is_trending, is_featured, is_approved, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of baselineItems) {
      const hash = computeUniverseDedupeKey(item.domain, item.title, item.sourceUrl);
      insertUni.run(
        `uni-${item.externalId}`,
        item.externalId,
        hash,
        item.domain,
        item.subCategory,
        item.title,
        item.titleAr,
        item.summary,
        item.summaryAr,
        item.region,
        item.country,
        item.countryAr,
        item.language,
        item.creatorOrPublisher,
        item.sourceProvider,
        item.sourceUrl,
        item.playbackUrl,
        item.youtubeId,
        item.playbackKind,
        item.isPlayable ? 1 : 0,
        item.isLive ? 1 : 0,
        item.streamHealth,
        now,
        item.thumbnailUrl,
        item.publishedAt,
        item.eventDate,
        item.locationText,
        JSON.stringify(item.watchProviders),
        item.metricLabel,
        item.metricValue,
        item.isTrending ? 1 : 0,
        item.isFeatured ? 1 : 0,
        item.isApproved ? 1 : 0,
        item.isActive ? 1 : 0,
        now,
        now,
      );
    }
  }

  // Baseline verified sports competitions directory entry if empty (live scores overwrite on sync)
  const fixCount = (db.prepare('SELECT COUNT(*) AS cnt FROM sports_fixtures').get() as { cnt: number }).cnt;
  if (fixCount === 0) {
    const seedFixtures: SportsFixture[] = [
      {
        id: 'fix-caf-directory',
        externalId: 'caf-champions-info',
        sport: 'football',
        leagueSlug: 'caf.champions',
        leagueName: 'CAF Champions League & African Competitions',
        region: 'africa',
        country: 'Pan-African',
        homeTeam: 'CAF Interclub & National Competitions',
        awayTeam: 'Live Match Centre',
        homeScore: '-',
        awayScore: '-',
        status: 'scheduled',
        statusDetail: 'Synchronize live fixtures from ESPN & TheSportsDB',
        kickoffAt: now,
        venue: 'Continental Venues',
        broadcasterName: 'CAF Official / Supersport / beIN Sports (External)',
        broadcasterUrl: 'https://www.cafonline.com/',
        isStreamAvailable: false,
        sourceProvider: 'CAF Official Reference',
        updatedAt: now,
      },
    ];
    const insertFix = db.prepare(`
      INSERT OR IGNORE INTO sports_fixtures (
        id, external_id, sport, league_slug, league_name, region, country,
        home_team, away_team, home_score, away_score, status, status_detail,
        kickoff_at, venue, broadcaster_name, broadcaster_url, is_stream_available,
        source_provider, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const f of seedFixtures) {
      insertFix.run(
        f.id, f.externalId, f.sport, f.leagueSlug, f.leagueName, f.region, f.country,
        f.homeTeam, f.awayTeam, f.homeScore, f.awayScore, f.status, f.statusDetail,
        f.kickoffAt, f.venue, f.broadcasterName, f.broadcasterUrl, f.isStreamAvailable ? 1 : 0,
        f.sourceProvider, f.updatedAt,
      );
    }
  }

  // Idempotent classification backfill for existing universe_items rows
  const unclassified = db
    .prepare(`
      SELECT id, domain, external_id, sub_category, source_provider, playback_kind, playback_url, title, published_at, is_live
      FROM universe_items
      WHERE media_type = '' OR content_format = '' OR genres_json = '[]'
    `)
    .all() as {
      id: string;
      domain: UniverseDomain;
      external_id: string;
      sub_category: string;
      source_provider: string;
      playback_kind: UniverseItem['playbackKind'];
      playback_url: string;
      title: string;
      published_at: string;
      is_live: number;
    }[];

  if (unclassified.length > 0) {
    const updateCls = db.prepare(`
      UPDATE universe_items
      SET media_type = ?, content_format = ?, genres_json = ?, release_year = COALESCE(release_year, ?), age_rating = ?
      WHERE id = ?
    `);
    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const r of unclassified) {
        const cls = classifyUniverseItem({
          domain: r.domain,
          externalId: r.external_id,
          subCategory: r.sub_category,
          sourceProvider: r.source_provider,
          playbackKind: r.playback_kind,
          playbackUrl: r.playback_url,
          title: r.title,
          publishedAt: r.published_at,
          isLive: Boolean(r.is_live),
        });
        updateCls.run(cls.mediaType, cls.contentFormat, JSON.stringify(cls.genres), cls.releaseYear, cls.ageRating, r.id);
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // Seed Artists, Comedians & Talent Directory (truthful verification badges; candidates transparently flagged)
  const artistsCount = (db.prepare('SELECT COUNT(*) AS cnt FROM artists').get() as { cnt: number }).cnt;
  if (artistsCount === 0) {
    const seedArtists: {
      id: string;
      slug: string;
      name: string;
      stageName: string;
      roleType: string;
      country: string;
      region: string;
      bio: string;
      bioAr: string;
      socialLinks: Record<string, string>;
      latestRelease: string;
      verificationStatus: 'verified' | 'official_channel' | 'candidate_unverified';
      tags: string[];
      featured: boolean;
    }[] = [
      {
        id: 'art-drxwizid-249',
        slug: 'drxwizid-249',
        name: 'Drxwizid 249',
        stageName: 'Drxwizid 249 · ONE JUNUBI',
        roleType: 'dj',
        country: 'South Sudan',
        region: 'south_sudan',
        bio: 'DJ & South Sudanese Urban Pop / Club Remix producer featured on the official ONE JUNUBI YouTube channel.',
        bioAr: 'دي جي ومنتج موسيقى حضرية من جنوب السودان على قناة ONE JUNUBI الرسمية.',
        socialLinks: {
          youtube: 'https://www.youtube.com/@onejunubi',
          tiktok: 'https://www.tiktok.com/@onejunubi64',
        },
        latestRelease: 'Ana Bi Duru & Nonstop Junubi Mixes',
        verificationStatus: 'official_channel',
        tags: ['Afrobeats', 'Juba Club', 'DJ Mix', 'South Sudan'],
        featured: true,
      },
      {
        id: 'art-emmanuel-jal',
        slug: 'emmanuel-jal',
        name: 'Emmanuel Jal',
        stageName: 'Emmanuel Jal',
        roleType: 'musician',
        country: 'South Sudan',
        region: 'south_sudan',
        bio: 'Internationally recognized South Sudanese hip-hop & peace artist, activist, and film composer.',
        bioAr: 'فنان هيب هوب وناشط سلام دولي من جنوب السودان.',
        socialLinks: {
          website: 'https://emmanueljal.com/',
        },
        latestRelease: 'Discography indexed via Apple Music & YouTube',
        verificationStatus: 'verified',
        tags: ['Hip Hop', 'East Africa', 'Peace Music', 'South Sudan'],
        featured: true,
      },
      {
        id: 'art-mary-boyoi',
        slug: 'mary-boyoi',
        name: 'Mary Boyoi',
        stageName: 'Mary Boyoi',
        roleType: 'musician',
        country: 'South Sudan',
        region: 'south_sudan',
        bio: 'Celebrated South Sudanese singer and cultural ambassador known for traditional & contemporary Afro-folk releases.',
        bioAr: 'مطربة وسفيرة ثقافية بارزة من جنوب السودان.',
        socialLinks: {},
        latestRelease: 'Refer to catalogue directory for official audio previews',
        verificationStatus: 'verified',
        tags: ['Afro-Folk', 'South Sudan', 'Traditional', 'Vocal'],
        featured: true,
      },
      {
        id: 'art-amr-diab',
        slug: 'amr-diab',
        name: 'Amr Diab',
        stageName: 'Amr Diab',
        roleType: 'musician',
        country: 'Egypt',
        region: 'arabic',
        bio: 'Iconic Egyptian Arabic Pop artist whose catalogue tracks are indexed in ONE JUNUBI Arabic Music discovery.',
        bioAr: 'نجم البوب العربي المصري عمرو دياب.',
        socialLinks: {},
        latestRelease: 'Arabic Pop Catalogue',
        verificationStatus: 'verified',
        tags: ['Arabic Pop', 'Egypt', 'MENA'],
        featured: false,
      },
      {
        id: 'art-burna-boy',
        slug: 'burna-boy',
        name: 'Burna Boy',
        stageName: 'Burna Boy',
        roleType: 'musician',
        country: 'Nigeria',
        region: 'africa',
        bio: 'Nigerian Afrofusion & Afrobeats recording artist featured in African Music discovery.',
        bioAr: 'فنان الأفروبيت النيجيري بيرنا بوي.',
        socialLinks: {},
        latestRelease: 'African Afrofusion Catalogue',
        verificationStatus: 'verified',
        tags: ['Afrobeats', 'Nigeria', 'Africa'],
        featured: false,
      },
      {
        id: 'art-diamond-platnumz',
        slug: 'diamond-platnumz',
        name: 'Diamond Platnumz',
        stageName: 'Diamond Platnumz',
        roleType: 'musician',
        country: 'Tanzania',
        region: 'africa',
        bio: 'Tanzanian Bongo Flava artist featured in East African Music discovery.',
        bioAr: 'فنان بونغو فلافا التنزاني دايموند بلاتنومز.',
        socialLinks: {},
        latestRelease: 'East African Bongo Flava Catalogue',
        verificationStatus: 'verified',
        tags: ['Bongo Flava', 'East Africa', 'Tanzania'],
        featured: false,
      },
      // Requested South Sudanese candidate artists — transparently marked candidate_unverified until verified by Owner Studio
      ...(['Don So', 'Medukola', 'Wizzy', 'DSN', 'Alitura', 'Young Boi', 'Jeyam', 'Wanda Son', 'Ex-Wizzy'] as const).map(
        (candidateName) => {
          const slug = candidateName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          return {
            id: `art-cand-${slug}`,
            slug,
            name: candidateName,
            stageName: candidateName,
            roleType: 'musician',
            country: 'South Sudan',
            region: 'south_sudan',
            bio: `Candidate South Sudanese talent profile (${candidateName}). Pending official social links, discography confirmation, and verification via Owner Studio.`,
            bioAr: `ملف مرشح لموهبة من جنوب السودان (${candidateName}) — بانتظار التوثيق الرسمي وإضافة الروابط عبر استوديو المالك.`,
            socialLinks: {},
            latestRelease: 'Awaiting verified official release link',
            verificationStatus: 'candidate_unverified' as const,
            tags: ['South Sudan', 'Candidate Directory', 'Music & Talent'],
            featured: false,
          };
        },
      ),
    ];

    const insertArt = db.prepare(`
      INSERT OR IGNORE INTO artists (
        id, slug, name, stage_name, role_type, country, region, bio, bio_ar, avatar_url,
        social_links_json, latest_release, verification_status, category_tags_json, is_featured, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const a of seedArtists) {
      insertArt.run(
        a.id,
        a.slug,
        a.name,
        a.stageName,
        a.roleType,
        a.country,
        a.region,
        a.bio,
        a.bioAr,
        JSON.stringify(a.socialLinks),
        a.latestRelease,
        a.verificationStatus,
        JSON.stringify(a.tags),
        a.featured ? 1 : 0,
        now,
        now,
      );
    }
  }

  // Seed ONE JUNUBI Official Company Social Accounts (never fabricate credentials or links)
  const socialAccounts: {
    id: string;
    platform: string;
    handle: string;
    displayName: string;
    officialUrl: string;
    channelId: string;
    status: string;
    notes: string;
  }[] = [
    {
      id: 'csa-youtube',
      platform: 'youtube',
      handle: '@onejunubi',
      displayName: 'ONE JUNUBI Official YouTube',
      officialUrl: 'https://www.youtube.com/@onejunubi',
      channelId: 'UCrDUGUB5CF-OZFj1kE2nbKw',
      status: 'rss_connected',
      notes: 'Connected directly via verified official YouTube channel RSS feed (UCrDUGUB5CF-OZFj1kE2nbKw).',
    },
    {
      id: 'csa-facebook',
      platform: 'facebook',
      handle: 'ONE JUNUBI Official Facebook',
      displayName: 'ONE JUNUBI Facebook Page',
      officialUrl: 'https://www.facebook.com/share/1Fd9vTDs19/',
      channelId: '',
      status: 'awaiting_oauth_app',
      notes: 'Official link active. Automated Graph API sync awaits FACEBOOK_APP_ID and FACEBOOK_APP_SECRET. Manual publishing is active in Owner Studio.',
    },
    {
      id: 'csa-tiktok',
      platform: 'tiktok',
      handle: '@onejunubi64',
      displayName: 'ONE JUNUBI Official TikTok',
      officialUrl: 'https://www.tiktok.com/@onejunubi64',
      channelId: '',
      status: 'awaiting_oauth_app',
      notes: 'Official profile active (@onejunubi64). Automated TikTok Display API sync awaits TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET.',
    },
    {
      id: 'csa-whatsapp',
      platform: 'whatsapp',
      handle: '+20 114 948 3721',
      displayName: 'ONE JUNUBI Official WhatsApp',
      officialUrl: 'https://wa.me/201149483721',
      channelId: '',
      status: 'direct_contact',
      notes: 'Official company WhatsApp contact & artist submission desk (Cairo, Egypt).',
    },
    {
      id: 'csa-instagram',
      platform: 'instagram',
      handle: 'Unlinked',
      displayName: 'ONE JUNUBI Instagram',
      officialUrl: '',
      channelId: '',
      status: 'awaiting_profile_link',
      notes: 'Awaiting confirmed official Instagram profile link from ONE JUNUBI ownership.',
    },
  ];

  const upsertSocialAcc = db.prepare(`
    INSERT OR IGNORE INTO company_social_accounts (
      id, platform, handle, display_name, official_url, channel_id, connection_status, sync_error, last_sync_at, items_synced, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '', NULL, 0, ?)
  `);
  for (const acc of socialAccounts) {
    upsertSocialAcc.run(acc.id, acc.platform, acc.handle, acc.displayName, acc.officialUrl, acc.channelId, acc.status, acc.notes);
  }

  const companyPostsCount = (db.prepare('SELECT COUNT(*) AS cnt FROM company_social_posts').get() as { cnt: number }).cnt;
  if (companyPostsCount === 0) {
    const insertPost = db.prepare(`
      INSERT OR IGNORE INTO company_social_posts (
        id, platform, account_id, external_id, category, title, title_ar, summary, summary_ar,
        media_url, playback_url, youtube_id, thumbnail_url, status, is_featured, published_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?)
    `);
    insertPost.run(
      'csp-launch-one-junubi',
      'one_junubi',
      'csa-whatsapp',
      'launch-2026',
      'Company Updates',
      'ONE JUNUBI Official Media & Entertainment Desk — Cairo & Worldwide',
      'المكتب الإعلامي الرسمي لـ ONE JUNUBI — القاهرة والعالم',
      'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME. Artists, comedians, creators and broadcasters can submit verified official channels via +20 114 948 3721 or onejunubi.2020@gmail.com.',
      'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد. يمكن للفنانين والمذيعين وصناع المحتوى التواصل لتوثيق قنواتهم الرسمية عبر واتساب +20 114 948 3721.',
      'https://wa.me/201149483721',
      '',
      '',
      '',
      1,
      now,
      now,
    );
    insertPost.run(
      'csp-tiktok-official',
      'tiktok',
      'csa-tiktok',
      'tiktok-onejunubi64',
      'Entertainment',
      'Follow @onejunubi64 on TikTok for Short Clips & Artist Spotlights',
      'تابعوا @onejunubi64 على تيك توك لمقاطع الفيديو القصيرة وإبراز المواهب',
      'Official ONE JUNUBI TikTok showcase featuring South Sudanese & African entertainment, music clips, comedy highlights and community moments.',
      'الحساب الرسمي لـ ONE JUNUBI على تيك توك للموسيقى والكوميديا ومقاطع الترفيه.',
      'https://www.tiktok.com/@onejunubi64',
      '',
      '',
      '',
      1,
      now,
      now,
    );
    insertPost.run(
      'csp-facebook-official',
      'facebook',
      'csa-facebook',
      'fb-onejunubi-official',
      'Announcements',
      'Join ONE JUNUBI Official Facebook Community',
      'انضموا إلى صفحة ONE JUNUBI الرسمية على فيسبوك',
      'Live event announcements, music releases, comedy updates and community news shared across South Sudan, Africa, MENA and the global diaspora.',
      'إعلانات الفعاليات المباشرة والإصدارات الموسيقية وأخبار المجتمع على فيسبوك.',
      'https://www.facebook.com/share/1Fd9vTDs19/',
      '',
      '',
      '',
      0,
      now,
      now,
    );
  }

  // Idempotently ensure the authentic beIN SPORTS & official entertainment/sports portals are present
  seedBeinSportsDirectory(db);
  seedOfficialPlatforms(db);
  seedSouthSudanMediaDirectory(db);
}

