import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AnnouncementItem,
  CategoryRecord,
  CompanyInfo,
  MediaItem,
  PlatformSettings,
  VipPlan,
} from '../shared/types.ts';
import { initUniverseSchema, seedUniverseDefaults } from './universeSeed.ts';
import { verifyAndRestoreBackup, type BackupArchive } from './backups.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'one_junubi.db');

let dbInstance: DatabaseSync | null = null;

export function getDataDir(): string {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  return DATA_DIR;
}

function quarantineCorruptDbFiles(): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const file = `${DB_PATH}${suffix}`;
    if (fs.existsSync(file)) {
      try {
        fs.renameSync(file, `${file}.corrupt-${stamp}`);
      } catch {
        try {
          fs.unlinkSync(file);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }
}

function tryAutoRestoreLatestBackup(db: DatabaseSync): void {
  const backupsDir = path.join(DATA_DIR, 'backups');
  if (!fs.existsSync(backupsDir)) return;
  const files = fs
    .readdirSync(backupsDir)
    .filter((f) => f.startsWith('one-junubi-backup-') && f.endsWith('.json'))
    .sort()
    .reverse();

  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(backupsDir, file), 'utf8');
      const archive = JSON.parse(raw) as BackupArchive;
      verifyAndRestoreBackup(db, archive, 'auto-recovery', true);
      console.warn(`[ONE JUNUBI] Recovered database automatically from backup ${file}`);
      return;
    } catch {
      // try next older snapshot
    }
  }
}

function openAndCheckDb(): DatabaseSync {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = DELETE;');
  db.exec('PRAGMA synchronous = FULL;');
  db.exec('PRAGMA foreign_keys = ON;');
  const check = db.prepare('PRAGMA quick_check;').get() as Record<string, string> | undefined;
  const status = check ? Object.values(check)[0] : '';
  if (status !== 'ok') {
    db.close();
    throw new Error(`SQLite quick_check failed: ${status}`);
  }
  return db;
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  getDataDir();
  let db: DatabaseSync;
  let recovered = false;
  try {
    db = openAndCheckDb();
  } catch (err) {
    console.error('[ONE JUNUBI] Corrupt SQLite database detected; quarantining and rebuilding:', err);
    quarantineCorruptDbFiles();
    db = openAndCheckDb();
    recovered = true;
  }
  initSchema(db);
  initUniverseSchema(db);
  if (recovered) {
    tryAutoRestoreLatestBackup(db);
  }
  seedInitialCatalog(db);
  seedUniverseDefaults(db);
  runIdempotentRepairs(db);
  dbInstance = db;
  return db;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      recovery_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      is_vip INTEGER NOT NULL DEFAULT 0,
      is_private INTEGER NOT NULL DEFAULT 0,
      is_suspended INTEGER NOT NULL DEFAULT 0,
      avatar_url TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT 'South Sudan',
      preferred_language TEXT NOT NULL DEFAULT 'en',
      preferred_theme TEXT NOT NULL DEFAULT 'dark',
      linked_providers_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      category TEXT NOT NULL,
      region TEXT NOT NULL,
      country TEXT NOT NULL,
      country_ar TEXT NOT NULL,
      language TEXT NOT NULL,
      artist_or_host TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      description_ar TEXT NOT NULL,
      stream_url TEXT NOT NULL,
      fallback_url TEXT NOT NULL DEFAULT '',
      youtube_id TEXT NOT NULL DEFAULT '',
      playback_kind TEXT NOT NULL,
      provider_name TEXT NOT NULL,
      is_live INTEGER NOT NULL DEFAULT 0,
      is_vip INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      views_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      kind TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS community_pages (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      category TEXT NOT NULL,
      region TEXT NOT NULL,
      country TEXT NOT NULL,
      description TEXT NOT NULL,
      description_ar TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      is_private INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL,
      page_id TEXT,
      kind TEXT NOT NULL DEFAULT 'post',
      content TEXT NOT NULL,
      media_url TEXT NOT NULL DEFAULT '',
      media_type TEXT NOT NULL DEFAULT 'none',
      shares_count INTEGER NOT NULL DEFAULT 0,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS post_likes (
      user_id TEXT NOT NULL,
      post_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, post_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      post_id TEXT,
      media_id TEXT,
      parent_id TEXT,
      author_id TEXT NOT NULL,
      content TEXT NOT NULL,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS follows (
      id TEXT PRIMARY KEY,
      follower_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'accepted',
      created_at TEXT NOT NULL,
      UNIQUE (follower_id, target_type, target_id),
      FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS saved_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      item_type TEXT NOT NULL,
      item_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (user_id, item_type, item_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL,
      media_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, media_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS view_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      media_id TEXT NOT NULL,
      progress_seconds INTEGER NOT NULL DEFAULT 0,
      played_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      actor_id TEXT,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      body TEXT NOT NULL,
      body_ar TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      body TEXT NOT NULL,
      body_ar TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'announcement',
      link_url TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vip_plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      price_label TEXT NOT NULL,
      billing_cycle TEXT NOT NULL,
      features_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS kv_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backup_logs (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      record_count INTEGER NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      kind TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      otp_salt TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ok',
      detail TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      window_start_ms INTEGER NOT NULL,
      locked_until_ms INTEGER,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      sender_name TEXT NOT NULL,
      sender_email TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT 'general',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_tickets (
      id TEXT PRIMARY KEY,
      event_title TEXT NOT NULL,
      event_title_ar TEXT NOT NULL,
      event_date TEXT NOT NULL,
      venue TEXT NOT NULL,
      country TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'culture',
      ticket_status TEXT NOT NULL DEFAULT 'one_junubi_reservation',
      price_label TEXT NOT NULL DEFAULT 'Community Registration',
      official_ticket_url TEXT NOT NULL DEFAULT '',
      available_count INTEGER NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backup_alerts (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_media_category ON media_items(category, region, is_active);
    CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_contact_created ON contact_messages(created_at DESC);
  `);

  const ensureCol = (table: string, col: string, def: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  };
  ensureCol('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureCol('users', 'mfa_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureCol('media_items', 'alternative_stream_url', "TEXT NOT NULL DEFAULT ''");
  ensureCol('media_items', 'subtitles_url', "TEXT NOT NULL DEFAULT ''");
  ensureCol('media_items', 'is_downloadable', 'INTEGER NOT NULL DEFAULT 0');
  ensureCol('comments', 'parent_id', 'TEXT');
  ensureCol('view_history', 'duration_seconds', 'INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(parent_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_view_history_user_played ON view_history(user_id, played_at DESC);');

  // Backwards-compatible schema migration ledger (tracks applied additive migrations safely)
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const recordMigration = db.prepare(
    'INSERT OR IGNORE INTO schema_migrations (id, description, applied_at) VALUES (?, ?, ?)',
  );
  const migNow = new Date().toISOString();
  const baselineMigrations: [string, string][] = [
    ['001_core_schema', 'Core users, media_items, social, settings, security, backup_logs, and audit_logs tables'],
    ['002_universe_directory', 'Unified universe_items, providers, sports_fixtures, sports_standings, artists, and country_directories'],
    ['003_comments_parent_id', 'Additive nullable comments.parent_id and idx_comments_parent for nested comment replies'],
    ['004_view_history_duration_seconds', 'Additive view_history.duration_seconds and idx_view_history_user_played for Continue Watching'],
    ['005_media_artwork_persistence', 'Official artwork thumbnail_url on media_items and image_url on announcements'],
    ['006_schema_migrations_tracking', 'Safe additive schema_migrations ledger for continuous zero-downtime releases'],
  ];
  for (const [id, description] of baselineMigrations) {
    recordMigration.run(id, description, migNow);
  }
}

function seedInitialCatalog(db: DatabaseSync): void {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM media_items').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const now = new Date().toISOString();

  const mediaSeed: MediaItem[] = [
    // LIVE TELEVISION — Real public HLS broadcast streams & official portals
    {
      id: 'tv-aje-live',
      title: 'Al Jazeera English',
      titleAr: 'الجزيرة الإنجليزية',
      category: 'tv',
      region: 'arabic',
      country: 'Qatar',
      countryAr: 'قطر',
      language: 'English',
      artistOrHost: 'Al Jazeera Media Network',
      description: '24/7 international news, documentaries, and live global coverage.',
      descriptionAr: 'تغطية إخبارية دولية وبرامج وثائقية على مدار الساعة.',
      streamUrl: 'https://live-hls-apps-aje-v3-fa.getaj.net/AJE/index.m3u8',
      fallbackUrl: 'https://www.aljazeera.com/live',
      youtubeId: 'gCNeDWCI0vo',
      playbackKind: 'hls',
      providerName: 'Al Jazeera Network',
      isLive: true,
      isVip: false,
      isFeatured: true,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-aja-live',
      title: 'Al Jazeera Arabic',
      titleAr: 'قناة الجزيرة مباشر',
      category: 'tv',
      region: 'arabic',
      country: 'Qatar',
      countryAr: 'قطر',
      language: 'Arabic',
      artistOrHost: 'شبكة الجزيرة الإعلامية',
      description: 'Live Arabic international news and regional political affairs.',
      descriptionAr: 'البث المباشر لقناة الجزيرة الإخبارية العربية.',
      streamUrl: 'https://live-hls-v3-aja.getaj.net/AJA-V3/index.m3u8',
      fallbackUrl: 'https://www.aljazeera.net/live',
      youtubeId: 'bNyUyrR0PHo',
      playbackKind: 'hls',
      providerName: 'Al Jazeera Network',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-dw-en',
      title: 'DW English Live',
      titleAr: 'دويتشه فيله الإنجليزية',
      category: 'tv',
      region: 'europe',
      country: 'Germany',
      countryAr: 'ألمانيا',
      language: 'English',
      artistOrHost: 'Deutsche Welle',
      description: 'European perspective on world news, science, culture, and Africa.',
      descriptionAr: 'أخبار العالم والعلوم والثقافة من ألمانيا وأوروبا.',
      streamUrl: 'https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8',
      fallbackUrl: 'https://www.dw.com/en/live-tv/s-100825',
      youtubeId: '',
      playbackKind: 'hls',
      providerName: 'Deutsche Welle',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-dw-ar',
      title: 'DW Arabic Live',
      titleAr: 'دويتشه فيله عربية',
      category: 'tv',
      region: 'arabic',
      country: 'Germany',
      countryAr: 'ألمانيا',
      language: 'Arabic',
      artistOrHost: 'DW عربية',
      description: 'Arabic news, talk shows, and documentary programming from DW.',
      descriptionAr: 'برامج إخبارية وحوارية ووثائقية باللغة العربية.',
      streamUrl: 'https://dwamdstream103.akamaized.net/hls/live/2015526/dwstream103/index.m3u8',
      fallbackUrl: 'https://www.dw.com/ar',
      youtubeId: '',
      playbackKind: 'hls',
      providerName: 'Deutsche Welle',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-nhk-world',
      title: 'NHK World Japan',
      titleAr: 'إن إتش كي اليابان العالمية',
      category: 'tv',
      region: 'asia',
      country: 'Japan',
      countryAr: 'اليابان',
      language: 'English',
      artistOrHost: 'NHK Public Media',
      description: 'Asian news, technology, design, and cultural documentaries via official NHK World portal.',
      descriptionAr: 'أخبار آسيا والتكنولوجيا والثقافة عبر البوابة الرسمية لقناة NHK اليابانية.',
      streamUrl: '',
      fallbackUrl: 'https://www3.nhk.or.jp/nhkworld/en/live/',
      youtubeId: '',
      playbackKind: 'external',
      providerName: 'NHK World',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-france24-en',
      title: 'France 24 English',
      titleAr: 'فرانس 24 الإنجليزية',
      category: 'tv',
      region: 'europe',
      country: 'France',
      countryAr: 'فرنسا',
      language: 'English',
      artistOrHost: 'France Médias Monde',
      description: 'International news and African affairs live from Paris via official YouTube embed.',
      descriptionAr: 'أخبار دولية وشؤون أفريقية على مدار الساعة من باريس.',
      streamUrl: 'https://www.youtube.com/watch?v=l8PMl7tUDIE',
      fallbackUrl: 'https://www.france24.com/en/live',
      youtubeId: 'l8PMl7tUDIE',
      playbackKind: 'youtube',
      providerName: 'France 24',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-france24-ar',
      title: 'France 24 Arabic',
      titleAr: 'فرانس 24 العربية',
      category: 'tv',
      region: 'arabic',
      country: 'France',
      countryAr: 'فرنسا',
      language: 'Arabic',
      artistOrHost: 'فرانس 24',
      description: 'Arabic international news — opens official France 24 Arabic broadcaster portal.',
      descriptionAr: 'أخبار دولية باللغة العربية عبر البوابة الرسمية لقناة فرانس 24.',
      streamUrl: '',
      fallbackUrl: 'https://www.france24.com/ar/',
      youtubeId: '',
      playbackKind: 'external',
      providerName: 'France 24 Official Portal',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-bbc-arabic',
      title: 'BBC Arabic Live TV',
      titleAr: 'بي بي سي عربي مباشر',
      category: 'tv',
      region: 'arabic',
      country: 'United Kingdom',
      countryAr: 'المملكة المتحدة',
      language: 'Arabic',
      artistOrHost: 'BBC Arabic',
      description: '24/7 Arabic international news, MENA coverage, and documentaries.',
      descriptionAr: 'بث تلفزيوني مباشر للأخبار العربية والدولية على مدار الساعة من بي بي سي.',
      streamUrl: 'https://vs-hls-pushb-ww-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_arabic_tv/mobile_wifi_main_sd_abr_v2.m3u8',
      fallbackUrl: 'https://www.bbc.com/arabic',
      youtubeId: '',
      playbackKind: 'hls',
      providerName: 'BBC Arabic',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-nasa-live',
      title: 'NASA Public Broadcast',
      titleAr: 'بث وكالة ناسا الفضائية',
      category: 'tv',
      region: 'north_america',
      country: 'United States',
      countryAr: 'الولايات المتحدة',
      language: 'English',
      artistOrHost: 'NASA Television',
      description: 'Live Earth views, orbital missions, and science broadcasts via official NASA YouTube Live.',
      descriptionAr: 'بث مباشر لمهمات الفضاء والعلوم.',
      streamUrl: 'https://www.youtube.com/watch?v=21X5lGlDOfg',
      fallbackUrl: 'https://plus.nasa.gov/',
      youtubeId: '21X5lGlDOfg',
      playbackKind: 'youtube',
      providerName: 'NASA',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-ssbc-juba',
      title: 'SSBC South Sudan Television',
      titleAr: 'تلفزيون جنوب السودان الرسمي',
      category: 'tv',
      region: 'south_sudan',
      country: 'South Sudan',
      countryAr: 'جنوب السودان',
      language: 'English / Arabic',
      artistOrHost: 'South Sudan Broadcasting Corporation',
      description: 'National television of South Sudan — official SSBC YouTube broadcast & Juba updates.',
      descriptionAr: 'الهيئة القومية للإذاعة والتلفزيون في جنوب السودان من جوبا.',
      streamUrl: 'https://www.youtube.com/watch?v=q4-oSiDvaLc',
      fallbackUrl: 'https://www.youtube.com/@ssbcofficial',
      youtubeId: 'q4-oSiDvaLc',
      playbackKind: 'youtube',
      providerName: 'SSBC Official',
      isLive: true,
      isVip: false,
      isFeatured: true,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'tv-africanews',
      title: 'Africanews Live',
      titleAr: 'أفريكانوز مباشر',
      category: 'tv',
      region: 'africa',
      country: 'Pan-African',
      countryAr: 'عموم أفريقيا',
      language: 'English',
      artistOrHost: 'Africanews',
      description: 'Pan-African independent news, business, culture, and sports.',
      descriptionAr: 'أخبار أفريقيا المستقلة والاقتصاد والثقافة والرياضة.',
      streamUrl: 'https://cdn-euronews.akamaized.net/live/eds/africanews-en/25049/index.m3u8',
      fallbackUrl: 'https://www.africanews.com/live/',
      youtubeId: 'NQjabhcL8so',
      playbackKind: 'hls',
      providerName: 'Africanews Official',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },

    // WORLDWIDE RADIO — Verified public Icecast/HTTP audio streams
    {
      id: 'rad-bbc-ws',
      title: 'BBC World Service',
      titleAr: 'بي بي سي العالمية',
      category: 'radio',
      region: 'international',
      country: 'United Kingdom',
      countryAr: 'المملكة المتحدة',
      language: 'English',
      artistOrHost: 'BBC Radio',
      description: 'Global news, Africa focus, and current affairs radio broadcast.',
      descriptionAr: 'إذاعة بي بي سي العالمية للأخبار والشؤون الأفريقية والدولية.',
      streamUrl: 'https://stream.live.vc.bbcmedia.co.uk/bbc_world_service',
      fallbackUrl: 'https://www.bbc.co.uk/sounds/play/live:bbc_world_service',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'BBC Audio',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'rad-rfi-afrique',
      title: 'RFI Afrique',
      titleAr: 'راديو فرنسا الدولي أفريقيا',
      category: 'radio',
      region: 'africa',
      country: 'Pan-African',
      countryAr: 'عموم أفريقيا',
      language: 'French / African',
      artistOrHost: 'RFI Afrique',
      description: 'African news, music, and cultural programming.',
      descriptionAr: 'أخبار وموسيقى وبرامج ثقافية أفريقية.',
      streamUrl: 'https://rfiafrique64k.ice.infomaniak.ch/rfiafrique-64.mp3',
      fallbackUrl: 'https://www.rfi.fr/fr/afrique/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'RFI',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'rad-mcd-arabic',
      title: 'Monte Carlo Doualiya',
      titleAr: 'إذاعة مونت كارلو الدولية',
      category: 'radio',
      region: 'arabic',
      country: 'France / MENA',
      countryAr: 'الشرق الأوسط',
      language: 'Arabic',
      artistOrHost: 'MCD Radio',
      description: 'Arabic live radio covering news, culture, and Mediterranean music.',
      descriptionAr: 'بث إذاعي عربي مباشر للأخبار والثقافة والموسيقى.',
      streamUrl: 'https://montecarlodoualiya128k.ice.infomaniak.ch/mc-doualiya.mp3',
      fallbackUrl: 'https://www.mc-doualiya.com/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'MCD',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'rad-eye-juba',
      title: 'Eye Radio 98.6 FM Juba',
      titleAr: 'راديو آي 98.6 إف إم جوبا',
      category: 'radio',
      region: 'south_sudan',
      country: 'South Sudan',
      countryAr: 'جنوب السودان',
      language: 'English / Arabic / Local',
      artistOrHost: 'Eye Radio South Sudan',
      description: 'Independent South Sudanese 98.6 FM radio live stream from Juba.',
      descriptionAr: 'بث مباشر لإذاعة آي راديو 98.6 إف إم المستقلة من جوبا بجنوب السودان.',
      streamUrl: 'https://media.streambrothers.com:8000/stream',
      fallbackUrl: 'https://eyeradio.org/live-stream/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'Eye Radio 98.6 FM Juba',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'rad-south-sudan',
      title: 'South Sudan Community Radio Live',
      titleAr: 'إذاعة جنوب السودان المجتمعية المباشرة',
      category: 'radio',
      region: 'south_sudan',
      country: 'South Sudan',
      countryAr: 'جنوب السودان',
      language: 'English / Arabic',
      artistOrHost: 'South Sudan Audio Feed',
      description: 'Live South Sudan community radio and diaspora broadcast stream.',
      descriptionAr: 'بث إذاعي مباشر لبرامج جنوب السودان والمجتمع.',
      streamUrl: 'https://stream2.svrdedicado.org/8056/stream',
      fallbackUrl: 'https://www.radiotamazuj.org/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'Verified Community Stream',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'rad-hawa-sudan',
      title: 'HAWA al Sudan Radio',
      titleAr: 'إذاعة هوى السودان',
      category: 'radio',
      region: 'arabic',
      country: 'Sudan',
      countryAr: 'السودان',
      language: 'Arabic',
      artistOrHost: 'HAWA al Sudan',
      description: 'Sudanese music, culture, and live community radio stream.',
      descriptionAr: 'موسيقى وثقافة وبث إذاعي مباشر من السودان.',
      streamUrl: 'https://stream.zeno.fm/mqctx1bfd8zuv',
      fallbackUrl: 'https://zeno.fm/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'Zeno FM',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'rad-somafm-groove',
      title: 'East Africa Radio FM',
      titleAr: 'راديو شرق أفريقيا إف إم',
      category: 'radio',
      region: 'africa',
      country: 'Tanzania',
      countryAr: 'تنزانيا',
      language: 'Swahili / English',
      artistOrHost: 'East Africa Radio',
      description: 'Live East African music, culture, and youth entertainment broadcast.',
      descriptionAr: 'بث مباشر لموسيقى وثقافة شرق أفريقيا.',
      streamUrl: 'https://eatv.radioca.st/stream',
      fallbackUrl: 'https://eatv.co.tz/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'East Africa Radio',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'rad-kexp',
      title: 'KEXP 90.3 FM Live',
      titleAr: 'كيه إي إكس بي 90.3 المباشر',
      category: 'radio',
      region: 'north_america',
      country: 'United States',
      countryAr: 'الولايات المتحدة',
      language: 'English',
      artistOrHost: 'KEXP Public Radio',
      description: 'Global music discovery, indie, world, and live studio sessions.',
      descriptionAr: 'اكتشاف الموسيقى العالمية والجلسات الحية.',
      streamUrl: 'https://kexp.streamguys1.com/kexp160.aac',
      fallbackUrl: 'https://www.kexp.org/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'KEXP',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },

    // MOVIES & SERIES — Legitimate Open-License HD MP4 Cinema (Archive.org + YouTube fallback)
    {
      id: 'mov-tears-of-steel',
      title: 'Tears of Steel (Open Sci-Fi Cinema)',
      titleAr: 'دموع الفولاذ (فيلم خيال علمي مفتوح)',
      category: 'movie',
      region: 'europe',
      country: 'Netherlands',
      countryAr: 'هولندا',
      language: 'English',
      artistOrHost: 'Blender Foundation',
      description: 'Full-length open-license sci-fi short feature produced by Blender Institute.',
      descriptionAr: 'فيلم خيال علمي مفتوح الترخيص بدقة عالية من إنتاج مؤسسة بلندر.',
      streamUrl: 'https://archive.org/download/Tears-of-Steel/tears_of_steel_720p.mp4',
      fallbackUrl: 'https://studio.blender.org/films/tears-of-steel/',
      youtubeId: 'R6MlUcmOul8',
      playbackKind: 'mp4',
      providerName: 'Blender Studio Open License',
      isLive: false,
      isVip: false,
      isFeatured: true,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'mov-sintel',
      title: 'Sintel (Animated Fantasy Feature)',
      titleAr: 'سينتل (فيلم فانتازيا رسوم متحركة)',
      category: 'movie',
      region: 'europe',
      country: 'Netherlands',
      countryAr: 'هولندا',
      language: 'English',
      artistOrHost: 'Colin Levy / Blender Studio',
      description: 'Critically acclaimed open-source animated fantasy adventure.',
      descriptionAr: 'مغامرة رسوم متحركة عالية الجودة متاحة للعرض المباشر.',
      streamUrl: 'https://archive.org/download/Sintel/sintel-2048-surround_512kb.mp4',
      fallbackUrl: 'https://studio.blender.org/films/sintel/',
      youtubeId: 'eRsGyueVLvQ',
      playbackKind: 'mp4',
      providerName: 'Blender Studio Open License',
      isLive: false,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'ser-cosmos-open',
      title: 'Big Buck Bunny & Open Cinema Anthology',
      titleAr: 'سينما الأنيميشن المفتوحة — الحلقة الأولى',
      category: 'series',
      region: 'international',
      country: 'International',
      countryAr: 'دولي',
      language: 'English',
      artistOrHost: 'Blender Institute Series',
      description: 'Open-license animated anthology feature in HD.',
      descriptionAr: 'الحلقة الافتتاحية من السلسلة الإبداعية المفتوحة.',
      streamUrl: 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4',
      fallbackUrl: 'https://studio.blender.org/films/cosmos-laundromat/',
      youtubeId: 'aqz-KE-bpKQ',
      playbackKind: 'mp4',
      providerName: 'Open Cinema Archive',
      isLive: false,
      isVip: true,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },

    // MUSIC & PODCASTS
    {
      id: 'mus-african-groove',
      title: 'Afrobeats & East Africa Rhythm Live',
      titleAr: 'إيقاعات أفروبيت وشرق أفريقيا المباشرة',
      category: 'music',
      region: 'south_sudan',
      country: 'South Sudan',
      countryAr: 'جنوب السودان',
      language: 'Instrumental / Multilingual',
      artistOrHost: 'One Junubi Sound Collective',
      description: 'Curated live African & Afrobeats world rhythm stream.',
      descriptionAr: 'بث موسيقي مستمر لإيقاعات أفريقيا وشرق أفريقيا.',
      streamUrl: 'https://a6.asurahosting.com:8880/radio.mp3',
      fallbackUrl: 'https://onejunubi.com/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'Verified African Sound Stream',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'pod-global-africa',
      title: 'BBC Focus on Africa Podcast Stream',
      titleAr: 'بودكاست التركيز على أفريقيا',
      category: 'podcast',
      region: 'africa',
      country: 'Pan-African',
      countryAr: 'عموم أفريقيا',
      language: 'English',
      artistOrHost: 'BBC Africa Desk',
      description: 'Daily stories shaping the African continent, diaspora, and innovation.',
      descriptionAr: 'قصص يومية حول القارة الأفريقية والشتات والابتكار.',
      streamUrl: 'https://stream.live.vc.bbcmedia.co.uk/bbc_world_service',
      fallbackUrl: 'https://www.bbc.co.uk/programmes/p02nrtyw',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'BBC Podcasts',
      isLive: false,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },

    // SPORTS, LIVE EVENTS & NEWS
    {
      id: 'spt-redbull-tv',
      title: 'Red Bull TV Sports & Live Action',
      titleAr: 'ريد بل تي في للرياضة والفعاليات الحية',
      category: 'sports',
      region: 'international',
      country: 'Austria',
      countryAr: 'النمسا',
      language: 'English',
      artistOrHost: 'Red Bull Media House',
      description: 'Official Red Bull TV live events portal. Direct Akamai HLS variant playlists currently return 404 (geo-restricted outside the official player).',
      descriptionAr: 'البوابة الرسمية لفعاليات ريد بل تي في المباشرة. روابط البث المباشر HLS مقيدة جغرافياً خارج المشغل الرسمي.',
      streamUrl: '',
      fallbackUrl: 'https://www.redbull.tv/en/events',
      youtubeId: '',
      playbackKind: 'external',
      providerName: 'Red Bull TV',
      isLive: true,
      isVip: false,
      isFeatured: true,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'evt-un-webtv',
      title: 'United Nations Global Live Events',
      titleAr: 'البث المباشر للفعاليات الدولية والأمم المتحدة',
      category: 'event',
      region: 'international',
      country: 'International',
      countryAr: 'دولي',
      language: 'Multilingual',
      artistOrHost: 'UN Web TV',
      description: 'Live diplomatic summits, humanitarian briefings, and global cultural events.',
      descriptionAr: 'بث مباشر للقمم الدولية والفعاليات الإنسانية والثقافية.',
      streamUrl: '',
      fallbackUrl: 'https://webtv.un.org/en',
      youtubeId: '',
      playbackKind: 'external',
      providerName: 'UN Web TV',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'nws-radio-tamazuj',
      title: 'Radio Tamazuj — South Sudan & Sudan News',
      titleAr: 'راديو تمازج — أخبار جنوب السودان والسودان',
      category: 'news',
      region: 'south_sudan',
      country: 'South Sudan',
      countryAr: 'جنوب السودان',
      language: 'Arabic / English',
      artistOrHost: 'Tamazuj News Desk',
      description: 'Independent bilingual reporting across South Sudan and border regions.',
      descriptionAr: 'تغطية إخبارية مستقلة ثنائية اللغة لجنوب السودان والمنطقة.',
      streamUrl: '',
      fallbackUrl: 'https://www.radiotamazuj.org/',
      youtubeId: '',
      playbackKind: 'external',
      providerName: 'Radio Tamazuj',
      isLive: false,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },

    // OFFICIAL YOUTUBE CHANNELS & VIDEOS
    {
      id: 'yt-ch-aj',
      title: 'Al Jazeera Official YouTube Broadcast',
      titleAr: 'قناة الجزيرة الرسمية على يوتيوب',
      category: 'youtube_channel',
      region: 'arabic',
      country: 'Qatar',
      countryAr: 'قطر',
      language: 'English',
      artistOrHost: 'Al Jazeera English',
      description: 'Authorized embedded live stream and official YouTube channel player.',
      descriptionAr: 'البث الرسمي المعتمد عبر مشغل يوتيوب المدمج.',
      streamUrl: 'https://www.youtube.com/@aljazeeraenglish',
      fallbackUrl: 'https://www.youtube.com/@aljazeeraenglish',
      youtubeId: 'gCNeDWCI0vo',
      playbackKind: 'youtube',
      providerName: 'YouTube Official',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
    {
      id: 'yt-vid-blender',
      title: 'Big Buck Bunny — 4K YouTube Feature',
      titleAr: 'فيلم الرسوم المتحركة المفتوح على يوتيوب',
      category: 'youtube_video',
      region: 'international',
      country: 'Netherlands',
      countryAr: 'هولندا',
      language: 'English',
      artistOrHost: 'Blender Foundation',
      description: 'Official YouTube premiere with full unified player controls and external fallback.',
      descriptionAr: 'عرض رسمي عبر يوتيوب مع تحكم كامل في المشغل الموحد.',
      streamUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      fallbackUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      youtubeId: 'aqz-KE-bpKQ',
      playbackKind: 'youtube',
      providerName: 'YouTube Official',
      isLive: false,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 0,
      createdAt: now,
    },
  ];

  const insertMedia = db.prepare(`
    INSERT INTO media_items (
      id, title, title_ar, category, region, country, country_ar, language,
      artist_or_host, description, description_ar, stream_url, fallback_url,
      youtube_id, playback_kind, provider_name, is_live, is_vip, is_featured,
      is_active, views_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const m of mediaSeed) {
    insertMedia.run(
      m.id, m.title, m.titleAr, m.category, m.region, m.country, m.countryAr,
      m.language, m.artistOrHost, m.description, m.descriptionAr, m.streamUrl,
      m.fallbackUrl, m.youtubeId, m.playbackKind, m.providerName,
      m.isLive ? 1 : 0, m.isVip ? 1 : 0, m.isFeatured ? 1 : 0, m.isActive ? 1 : 0,
      m.viewsCount, m.createdAt,
    );
  }

  const categoriesSeed: CategoryRecord[] = [
    { id: 'cat-live-tv', slug: 'tv', nameEn: 'Live Television', nameAr: 'البث التلفزيوني المباشر', kind: 'directory', sortOrder: 1, isActive: true },
    { id: 'cat-radio', slug: 'radio', nameEn: 'Worldwide Radio', nameAr: 'الإذاعات العالمية', kind: 'directory', sortOrder: 2, isActive: true },
    { id: 'cat-movies', slug: 'movie', nameEn: 'Cinema & Movies', nameAr: 'الأفلام والسينما', kind: 'video', sortOrder: 3, isActive: true },
    { id: 'cat-series', slug: 'series', nameEn: 'Series & Shows', nameAr: 'المسلسلات والبرامج', kind: 'video', sortOrder: 4, isActive: true },
    { id: 'cat-music', slug: 'music', nameEn: 'Music & Sound', nameAr: 'الموسيقى والألحان', kind: 'music', sortOrder: 5, isActive: true },
    { id: 'cat-podcasts', slug: 'podcast', nameEn: 'Podcasts', nameAr: 'البودكاست', kind: 'music', sortOrder: 6, isActive: true },
    { id: 'cat-sports', slug: 'sports', nameEn: 'Sports & Arenas', nameAr: 'الرياضة والملاعب', kind: 'video', sortOrder: 7, isActive: true },
    { id: 'cat-events', slug: 'event', nameEn: 'Live Events', nameAr: 'الفعاليات الحية', kind: 'directory', sortOrder: 8, isActive: true },
    { id: 'cat-youtube', slug: 'youtube', nameEn: 'YouTube Channels', nameAr: 'قنوات يوتيوب الرسمية', kind: 'video', sortOrder: 9, isActive: true },
  ];

  const insertCat = db.prepare(
    'INSERT INTO categories (id, slug, name_en, name_ar, kind, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (const c of categoriesSeed) {
    insertCat.run(c.id, c.slug, c.nameEn, c.nameAr, c.kind, c.sortOrder, c.isActive ? 1 : 0);
  }

  const announcementsSeed: AnnouncementItem[] = [
    {
      id: 'ann-welcome',
      title: 'Welcome to ONE JUNUBI Worldwide Broadcast Hub',
      titleAr: 'مرحباً بكم في منصة ون جنوبي للبث العالمي',
      body: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME — Stream live television, international radio, cinema, and creator stories across English and Arabic.',
      bodyAr: 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد — شاهد البث المباشر والإذاعات العالمية والسينما وقصص المبدعين.',
      kind: 'announcement',
      linkUrl: '',
      isActive: true,
      createdAt: now,
    },
  ];

  const insertAnn = db.prepare(
    'INSERT INTO announcements (id, title, title_ar, body, body_ar, kind, link_url, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  for (const a of announcementsSeed) {
    insertAnn.run(a.id, a.title, a.titleAr, a.body, a.bodyAr, a.kind, a.linkUrl, a.isActive ? 1 : 0, a.createdAt);
  }

  const vipPlansSeed: VipPlan[] = [
    {
      id: 'vip-free',
      name: 'Community Access',
      nameAr: 'الوصول المجتمعي المجاني',
      priceLabel: 'Free Forever',
      billingCycle: 'Open Access',
      features: ['All public Live TV & Worldwide Radio', 'Unified Search & Bilingual RTL/LTR', 'Social feed, likes, comments & stories'],
      isActive: true,
    },
    {
      id: 'vip-supporter',
      name: 'ONE JUNUBI VIP (Preview)',
      nameAr: 'عضوية ون جنوبي VIP (معاينة)',
      priceLabel: 'Owner-Verified Preview',
      billingCycle: 'Online Checkout Disabled',
      features: [
        'Priority HD streams & VIP Cinema releases (Owner-granted)',
        'Creator Page verification badge',
        'Cloud watchlist archive (no card billing active)',
      ],
      isActive: true,
    },
  ];

  const insertPlan = db.prepare(
    'INSERT INTO vip_plans (id, name, name_ar, price_label, billing_cycle, features_json, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (const p of vipPlansSeed) {
    insertPlan.run(p.id, p.name, p.nameAr, p.priceLabel, p.billingCycle, JSON.stringify(p.features), p.isActive ? 1 : 0);
  }

  const defaultSettings: PlatformSettings = {
    defaultLanguage: 'en',
    defaultTheme: 'dark',
    allowPublicRegistration: true,
    offlineSyncEnabled: true,
    autoBackupIntervalHours: 6,
    featuredHeroMediaId: 'tv-aje-live',
    showCommunityStories: true,
    showAnnouncementsBar: true,
  };

  const defaultCompany: CompanyInfo = {
    platformName: 'ONE JUNUBI',
    sloganEn: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
    sloganAr: 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد',
    aboutEn: 'ONE JUNUBI unites global television, radio, cinema, music, sports, and community creators in one accessible bilingual broadcasting home.',
    aboutAr: 'تجمع منصة ون جنوبي التلفزيون العالمي والإذاعة والسينما والموسيقى والرياضة ومجتمع المبدعين في منصة بث واحدة ثنائية اللغة.',
    contactEmail: 'onejunubi.2020@gmail.com',
    contactPhone: '+20 114 948 3721',
    whatsapp: '+20 114 948 3721',
    headquarters: 'Cairo, Egypt',
    copyrightText: '© 2026 ONE JUNUBI Worldwide Media Platform. All rights reserved.',
  };

  const insertKv = db.prepare('INSERT OR IGNORE INTO kv_settings (key, value_json, updated_at) VALUES (?, ?, ?)');
  insertKv.run('platform_settings', JSON.stringify(defaultSettings), now);
  insertKv.run('company_info', JSON.stringify(defaultCompany), now);
}

function runIdempotentRepairs(db: DatabaseSync): void {
  const now = new Date().toISOString();

  // Repair legacy / broken stream URLs in media_items on restored or existing databases
  const mediaRepairs: Array<{
    id: string;
    title?: string;
    titleAr?: string;
    region?: string;
    country?: string;
    countryAr?: string;
    language?: string;
    description?: string;
    descriptionAr?: string;
    streamUrl: string;
    fallbackUrl: string;
    youtubeId: string;
    playbackKind: string;
    providerName?: string;
  }> = [
    {
      id: 'tv-aje-live',
      streamUrl: 'https://live-hls-apps-aje-v3-fa.getaj.net/AJE/index.m3u8',
      fallbackUrl: 'https://www.aljazeera.com/live',
      youtubeId: 'gCNeDWCI0vo',
      playbackKind: 'hls',
    },
    {
      id: 'tv-aja-live',
      streamUrl: 'https://live-hls-v3-aja.getaj.net/AJA-V3/index.m3u8',
      fallbackUrl: 'https://www.aljazeera.net/live',
      youtubeId: 'bNyUyrR0PHo',
      playbackKind: 'hls',
    },
    {
      id: 'tv-france24-en',
      streamUrl: 'https://www.youtube.com/watch?v=l8PMl7tUDIE',
      fallbackUrl: 'https://www.france24.com/en/live',
      youtubeId: 'l8PMl7tUDIE',
      playbackKind: 'youtube',
    },
    {
      id: 'tv-france24-ar',
      streamUrl: '',
      fallbackUrl: 'https://www.france24.com/ar/',
      youtubeId: '',
      playbackKind: 'external',
      providerName: 'France 24 Official Portal',
    },
    {
      id: 'tv-nhk-world',
      streamUrl: '',
      fallbackUrl: 'https://www3.nhk.or.jp/nhkworld/en/live/',
      youtubeId: '',
      playbackKind: 'external',
    },
    {
      id: 'tv-nasa-live',
      region: 'north_america',
      streamUrl: 'https://www.youtube.com/watch?v=21X5lGlDOfg',
      fallbackUrl: 'https://plus.nasa.gov/',
      youtubeId: '21X5lGlDOfg',
      playbackKind: 'youtube',
    },
    {
      id: 'tv-africanews',
      streamUrl: 'https://cdn-euronews.akamaized.net/live/eds/africanews-en/25049/index.m3u8',
      fallbackUrl: 'https://www.africanews.com/live/',
      youtubeId: 'NQjabhcL8so',
      playbackKind: 'hls',
    },
    {
      id: 'tv-ssbc-juba',
      streamUrl: 'https://www.youtube.com/watch?v=q4-oSiDvaLc',
      fallbackUrl: 'https://www.youtube.com/@ssbcofficial',
      youtubeId: 'q4-oSiDvaLc',
      playbackKind: 'youtube',
      providerName: 'SSBC Official',
      description: 'National television of South Sudan — official SSBC YouTube broadcast & Juba updates.',
      descriptionAr: 'الهيئة القومية للإذاعة والتلفزيون في جنوب السودان من جوبا.',
    },
    {
      id: 'rad-eye-juba',
      streamUrl: 'https://media.streambrothers.com:8000/stream',
      fallbackUrl: 'https://eyeradio.org/live-stream/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'Eye Radio 98.6 FM Juba',
      description: 'Independent South Sudanese 98.6 FM radio live stream from Juba.',
      descriptionAr: 'بث مباشر لإذاعة آي راديو 98.6 إف إم المستقلة من جوبا بجنوب السودان.',
    },
    {
      id: 'rad-kexp',
      region: 'north_america',
      streamUrl: 'https://kexp.streamguys1.com/kexp160.aac',
      fallbackUrl: 'https://www.kexp.org/',
      youtubeId: '',
      playbackKind: 'audio',
    },
    {
      id: 'rad-somafm-groove',
      title: 'East Africa Radio FM',
      titleAr: 'راديو شرق أفريقيا إف إم',
      region: 'africa',
      country: 'Tanzania',
      countryAr: 'تنزانيا',
      language: 'Swahili / English',
      description: 'Live East African music, culture, and youth entertainment broadcast.',
      descriptionAr: 'بث مباشر لموسيقى وثقافة شرق أفريقيا.',
      streamUrl: 'https://eatv.radioca.st/stream',
      fallbackUrl: 'https://eatv.co.tz/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'East Africa Radio',
    },
    {
      id: 'mus-african-groove',
      title: 'Afrobeats & East Africa Rhythm Live',
      titleAr: 'إيقاعات أفروبيت وشرق أفريقيا المباشرة',
      streamUrl: 'https://a6.asurahosting.com:8880/radio.mp3',
      fallbackUrl: 'https://onejunubi.com/',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'Verified African Sound Stream',
    },
    {
      id: 'mov-tears-of-steel',
      streamUrl: 'https://archive.org/download/Tears-of-Steel/tears_of_steel_720p.mp4',
      fallbackUrl: 'https://studio.blender.org/films/tears-of-steel/',
      youtubeId: 'R6MlUcmOul8',
      playbackKind: 'mp4',
    },
    {
      id: 'mov-sintel',
      streamUrl: 'https://archive.org/download/Sintel/sintel-2048-surround_512kb.mp4',
      fallbackUrl: 'https://studio.blender.org/films/sintel/',
      youtubeId: 'eRsGyueVLvQ',
      playbackKind: 'mp4',
    },
    {
      id: 'ser-cosmos-open',
      streamUrl: 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4',
      fallbackUrl: 'https://studio.blender.org/films/cosmos-laundromat/',
      youtubeId: 'aqz-KE-bpKQ',
      playbackKind: 'mp4',
    },
  ];

  const updateMediaStmt = db.prepare(`
    UPDATE media_items
    SET stream_url = ?, fallback_url = ?, youtube_id = ?, playback_kind = ?,
        title = COALESCE(?, title), title_ar = COALESCE(?, title_ar),
        region = COALESCE(?, region), country = COALESCE(?, country),
        country_ar = COALESCE(?, country_ar), language = COALESCE(?, language),
        description = COALESCE(?, description), description_ar = COALESCE(?, description_ar),
        provider_name = COALESCE(?, provider_name)
    WHERE id = ?
  `);

  for (const r of mediaRepairs) {
    updateMediaStmt.run(
      r.streamUrl,
      r.fallbackUrl,
      r.youtubeId,
      r.playbackKind,
      r.title ?? null,
      r.titleAr ?? null,
      r.region ?? null,
      r.country ?? null,
      r.countryAr ?? null,
      r.language ?? null,
      r.description ?? null,
      r.descriptionAr ?? null,
      r.providerName ?? null,
      r.id,
    );
  }

  // Insert newly added verified channels/stations if absent from restored snapshot
  const insertMissingMedia = db.prepare(`
    INSERT OR IGNORE INTO media_items (
      id, title, title_ar, category, region, country, country_ar, language,
      artist_or_host, description, description_ar, stream_url, fallback_url,
      youtube_id, playback_kind, provider_name, is_live, is_vip, is_featured,
      is_active, views_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertMissingMedia.run(
    'tv-bbc-arabic',
    'BBC Arabic Live TV',
    'بي بي سي عربي مباشر',
    'tv',
    'arabic',
    'United Kingdom',
    'المملكة المتحدة',
    'Arabic',
    'BBC Arabic',
    '24/7 Arabic international news, MENA coverage, and documentaries.',
    'بث تلفزيوني مباشر للأخبار العربية والدولية على مدار الساعة من بي بي سي.',
    'https://vs-hls-pushb-ww-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_arabic_tv/mobile_wifi_main_sd_abr_v2.m3u8',
    'https://www.bbc.com/arabic',
    '',
    'hls',
    'BBC Arabic',
    1,
    0,
    0,
    1,
    0,
    now,
  );
  insertMissingMedia.run(
    'rad-south-sudan',
    'South Sudan Community Radio Live',
    'إذاعة جنوب السودان المجتمعية المباشرة',
    'radio',
    'south_sudan',
    'South Sudan',
    'جنوب السودان',
    'English / Arabic',
    'South Sudan Audio Feed',
    'Live South Sudan community radio and diaspora broadcast stream.',
    'بث إذاعي مباشر لبرامج جنوب السودان والمجتمع.',
    'https://stream2.svrdedicado.org/8056/stream',
    'https://www.radiotamazuj.org/',
    '',
    'audio',
    'Verified Community Stream',
    1,
    0,
    0,
    1,
    0,
    now,
  );
  insertMissingMedia.run(
    'rad-hawa-sudan',
    'HAWA al Sudan Radio',
    'إذاعة هوى السودان',
    'radio',
    'arabic',
    'Sudan',
    'السودان',
    'Arabic',
    'HAWA al Sudan',
    'Sudanese music, culture, and live community radio stream.',
    'موسيقى وثقافة وبث إذاعي مباشر من السودان.',
    'https://stream.zeno.fm/mqctx1bfd8zuv',
    'https://zeno.fm/',
    '',
    'audio',
    'Zeno FM',
    1,
    0,
    0,
    1,
    0,
    now,
  );

  // Repair baseline universe_items if restored with broken URLs
  db.prepare(`
    UPDATE universe_items
    SET playback_url = 'https://www.youtube.com/watch?v=21X5lGlDOfg',
        youtube_id = '21X5lGlDOfg',
        playback_kind = 'youtube',
        is_playable = 1,
        stream_health = 'verified',
        region = 'north_america',
        source_url = 'https://plus.nasa.gov/'
    WHERE external_id = 'tech-nasa-mars-ai'
  `).run();

  db.prepare(`
    UPDATE universe_items
    SET playback_url = 'https://archive.org/download/Tears-of-Steel/tears_of_steel_720p.mp4',
        youtube_id = 'R6MlUcmOul8',
        playback_kind = 'mp4',
        is_playable = 1,
        stream_health = 'verified'
    WHERE external_id = 'mov-open-cosmos'
  `).run();

  db.prepare(`
    UPDATE universe_items
    SET playback_url = 'https://a6.asurahosting.com:8880/radio.mp3',
        playback_kind = 'audio',
        is_playable = 1,
        stream_health = 'verified',
        source_url = 'https://onejunubi.com/'
    WHERE external_id = 'mus-nile-collective'
  `).run();

  // Replace stale non-verified payment claims on vip-supporter
  db.prepare(`
    UPDATE vip_plans
    SET name = 'ONE JUNUBI VIP (Preview)',
        name_ar = 'عضوية ون جنوبي VIP (معاينة)',
        price_label = 'Owner-Verified Preview',
        billing_cycle = 'Online Checkout Disabled',
        features_json = ?
    WHERE id = 'vip-supporter' AND price_label LIKE '%$9.99%'
  `).run(
    JSON.stringify([
      'Priority HD streams & VIP Cinema releases (Owner-granted)',
      'Creator Page verification badge',
      'Cloud watchlist archive (no card billing active)',
    ]),
  );

  // Repair mislabeled MLB row (4424) previously stored under sport='cricket'
  db.prepare("UPDATE sports_fixtures SET sport = 'baseball' WHERE league_slug = '4424' AND sport = 'cricket'").run();
  db.prepare("UPDATE universe_items SET sub_category = 'MLB Baseball' WHERE external_id LIKE 'tsdb-item-%' AND sub_category = 'MLB'").run();

  // Remove stale Blender Studio broken YouTube RSS channel placeholder if present cleanly
  db.prepare("DELETE FROM universe_items WHERE external_id LIKE 'ytrss-%' AND creator_or_publisher = 'Blender Studio' AND playback_kind != 'youtube'").run();

  // Migrate stale default company contact info to approved ONE JUNUBI Cairo details
  const existingCompany = getKvSetting<Partial<CompanyInfo>>(db, 'company_info', {});
  if (
    !existingCompany.contactEmail ||
    existingCompany.contactEmail === 'drxwizidbmbmusic@gmail.com' ||
    existingCompany.headquarters === 'Juba & Global Diaspora Network' ||
    !existingCompany.contactPhone
  ) {
    const mergedCompany: CompanyInfo = {
      platformName: existingCompany.platformName || 'ONE JUNUBI',
      sloganEn: existingCompany.sloganEn || 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
      sloganAr: existingCompany.sloganAr || 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد',
      aboutEn:
        existingCompany.aboutEn ||
        'ONE JUNUBI unites global television, radio, cinema, music, sports, and community creators in one accessible bilingual broadcasting home.',
      aboutAr:
        existingCompany.aboutAr ||
        'تجمع منصة ون جنوبي التلفزيون العالمي والإذاعة والسينما والموسيقى والرياضة ومجتمع المبدعين في منصة بث واحدة ثنائية اللغة.',
      contactEmail:
        !existingCompany.contactEmail || existingCompany.contactEmail === 'drxwizidbmbmusic@gmail.com'
          ? 'onejunubi.2020@gmail.com'
          : existingCompany.contactEmail,
      contactPhone: existingCompany.contactPhone || '+20 114 948 3721',
      whatsapp: existingCompany.whatsapp || '+20 114 948 3721',
      headquarters:
        !existingCompany.headquarters || existingCompany.headquarters === 'Juba & Global Diaspora Network'
          ? 'Cairo, Egypt'
          : existingCompany.headquarters,
      copyrightText:
        existingCompany.copyrightText || '© 2026 ONE JUNUBI Worldwide Media Platform. All rights reserved.',
    };
    setKvSetting(db, 'company_info', mergedCompany);
  }

  // Safe non-destructive schema extensions for official artwork on media_items and announcements
  const mediaCols = (db.prepare('PRAGMA table_info(media_items)').all() as { name: string }[]).map((c) => c.name);
  if (!mediaCols.includes('thumbnail_url')) {
    db.exec("ALTER TABLE media_items ADD COLUMN thumbnail_url TEXT NOT NULL DEFAULT ''");
  }
  const annCols = (db.prepare('PRAGMA table_info(announcements)').all() as { name: string }[]).map((c) => c.name);
  if (!annCols.includes('image_url')) {
    db.exec("ALTER TABLE announcements ADD COLUMN image_url TEXT NOT NULL DEFAULT ''");
  }

  // Repair Red Bull TV honestly: Akamai BoRB-AT master.m3u8 returns 200 but all variant child playlists return 404 (X-GeoBlock: trueAutomation).
  // Official portal https://www.redbull.tv/en/events returns HTTP 200.
  db.prepare(`
    UPDATE media_items
    SET stream_url = '',
        fallback_url = 'https://www.redbull.tv/en/events',
        playback_kind = 'external',
        description = 'Official Red Bull TV live events portal. Direct Akamai HLS variant playlists currently return HTTP 404 (geo-restricted outside the official player).',
        description_ar = 'البوابة الرسمية لفعاليات ريد بل تي في المباشرة. روابط البث المباشر HLS مقيدة جغرافياً خارج المشغل الرسمي (HTTP 404).'
    WHERE id = 'spt-redbull-tv' AND (stream_url LIKE '%rbmn-live.akamaized.net%' OR fallback_url LIKE '%redbull.com/int-en/live-events%')
  `).run();

  db.prepare(`
    UPDATE universe_items
    SET source_url = 'https://www.redbull.tv/en/events',
        playback_url = '',
        playback_kind = 'external',
        is_playable = 0,
        stream_health = 'external_only',
        audit_status = 'EXTERNAL_PLAYER_REQUIRED',
        fault_layer = 'external_broadcaster',
        embed_allowed = 0,
        official_website_status = 'ok',
        failure_reason = 'Akamai BoRB-AT master.m3u8 is cached HTTP 200, but all 6 variant child playlists (master_264..6660.m3u8) return HTTP 404 with X-GeoBlock: trueAutomation. Official portal https://www.redbull.tv/en/events is live (HTTP 200).',
        summary = 'Official Red Bull TV live events portal. Direct HLS playback requires the official Red Bull player due to broadcaster variant 404 / geo-restriction.'
    WHERE (id = 'uni-25e420411f8caf82' OR external_id = 'bcast-redbull-tv' OR lower(playback_url) LIKE '%rbmn-live.akamaized.net%')
  `).run();

  // Seed all 6 original supplied ONE JUNUBI official audio tracks (preserving exact original MP3 files & supplied PNG artwork)
  const officialTracks = [
    {
      id: 'oj-track-official-anthem',
      title: 'ONE JUNUBI — Official Anthem',
      titleAr: 'النشيد الرسمي لمنصة ون جنوبي',
      artist: 'ONE JUNUBI Official Sound',
      desc: 'Official flagship futuristic pop & Afro-fusion anthem — ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME (4:08 stereo master).',
      descAr: 'النشيد الرسمي الرئيسي لمنصة ون جنوبي — عالم واحد • عائلة واحدة • صوت واحد • بيت واحد (4:08).',
      url: '/assets/aistudio/ONE_JUNUBI_9204ddf5.mp3',
      thumb: '/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png',
      featured: 1,
    },
    {
      id: 'oj-track-ana-junubi',
      title: 'One Junubi / Ana Junubi (South Sudan Anthem)',
      titleAr: 'أنا جنوبي / ون جنوبي — النشيد الثنائي اللغة',
      artist: 'ONE JUNUBI Official Sound · Juba & Cairo',
      desc: 'Multilingual Arabic, English & Juba Afro-beat anthem celebrating unity, culture, and home in South Sudan (3:18).',
      descAr: 'نشيد أفروبيت متعدد اللغات بالعربية والإنجليزية وجوبا يحتفي بالوحدة والثقافة في جنوب السودان (3:18).',
      url: '/assets/aistudio/One_Junubi__1__cdb3b9f3.mp3',
      thumb: '/assets/aistudio/One_Junubi__More_Than_Media_f98cc6b7.png',
      featured: 1,
    },
    {
      id: 'oj-track-afrobeat-1',
      title: 'ONE JUNUBI Afrobeat Orchestra Anthem',
      titleAr: 'نشيد ون جنوبي أوركسترا أفروبيت',
      artist: 'ONE JUNUBI Official Sound',
      desc: 'Cinematic international Afrobeat orchestra edition of the official ONE JUNUBI sound identity (1:37).',
      descAr: 'النسخة الأوركسترالية العالمية لأفروبيت من الهوية الصوتية الرسمية لـ ONE JUNUBI (1:37).',
      url: '/assets/aistudio/Afrobeat_Anthem_36e218a0.mp3',
      thumb: '/assets/aistudio/One_Junubi__One_World__One_Sound_993d9820.png',
      featured: 1,
    },
    {
      id: 'oj-track-afrobeat-2',
      title: 'ONE JUNUBI Afrobeat Anthem (Alternate Mix)',
      titleAr: 'نشيد ون جنوبي أفروبيت (التوزيع البديل)',
      artist: 'ONE JUNUBI Official Sound',
      desc: 'Alternate broadcast mix of the ONE JUNUBI cinematic Afrobeat orchestra anthem (1:37).',
      descAr: 'التوزيع الإذاعي البديل لنشيد ون جنوبي أوركسترا أفروبيت (1:37).',
      url: '/assets/aistudio/Afrobeat_Anthem__1__a383d404.mp3',
      thumb: '/assets/aistudio/One_Junubi__A_Global_Media_Family-2_47f223e2.png',
      featured: 0,
    },
    {
      id: 'oj-track-juba-dance-1',
      title: 'Juba Street Dance',
      titleAr: 'رقصة شوارع جوبا',
      artist: 'ONE JUNUBI Official Sound · Juba',
      desc: 'High-energy South Sudanese street dance / Amapiano & Afropop original track from ONE JUNUBI (1:56).',
      descAr: 'أغنية أصلية إيقاعية من جنوب السودان تمزج الأما بيانو والأفروبوب (1:56).',
      url: '/assets/aistudio/Juba_Street_Dance_27ec0771.mp3',
      thumb: '/assets/aistudio/One_Junubi__More_Than_Media-1_d23fd4c9.png',
      featured: 1,
    },
    {
      id: 'oj-track-juba-dance-2',
      title: 'Juba Street Dance (Extended Mix)',
      titleAr: 'رقصة شوارع جوبا (النسخة المطولة)',
      artist: 'ONE JUNUBI Official Sound · Juba',
      desc: 'Extended club & radio mix of Juba Street Dance celebrating South Sudanese youth & nightlife (2:24).',
      descAr: 'النسخة المطولة الإذاعية من أغنية رقصة شوارع جوبا (2:24).',
      url: '/assets/aistudio/Juba_Street_Dance__1__9f055ff0.mp3',
      thumb: '/assets/aistudio/One_Junubi__Unified_Creative_World_90afae12.png',
      featured: 0,
    },
  ];
  const insertOfficialTrack = db.prepare(`
    INSERT OR IGNORE INTO media_items (
      id, title, title_ar, category, region, country, country_ar, language,
      artist_or_host, description, description_ar, stream_url, fallback_url,
      youtube_id, playback_kind, provider_name, is_live, is_vip, is_featured,
      is_active, views_count, created_at, alternative_stream_url, subtitles_url,
      is_downloadable, thumbnail_url
    ) VALUES (?, ?, ?, 'music', 'south_sudan', 'South Sudan', 'جنوب السودان', 'English / Arabic',
      ?, ?, ?, ?, '', '', 'audio', 'ONE JUNUBI Official', 0, 0, ?, 1, 0, ?, '', '', 0, ?)
  `);
  for (const tr of officialTracks) {
    insertOfficialTrack.run(
      tr.id,
      tr.title,
      tr.titleAr,
      tr.artist,
      tr.desc,
      tr.descAr,
      tr.url,
      tr.featured,
      now,
      tr.thumb,
    );
  }

  // Seed the 4 supplied official ONE JUNUBI announcement/promo banners (editable & replaceable in Owner Studio)
  const officialBanners = [
    {
      id: 'ann-general-banner',
      title: 'ONE JUNUBI — One World, One Entertainment Home',
      titleAr: 'ONE JUNUBI — عالم واحد وبيت ترفيهي واحد',
      body: 'Book media production, digital marketing, music promotion, or broadcast services directly with our Cairo headquarters.',
      bodyAr: 'احجز خدمات الإنتاج الإعلامي والتسويق الرقمي وترويج الموسيقى والبث مباشرة عبر مقرنا في القاهرة.',
      kind: 'ad',
      linkUrl: 'https://wa.me/201149483721',
      imageUrl: '/assets/aistudio/ONE_JUNUBI_General_Banner_371e7743.png',
    },
    {
      id: 'ann-broadcast-consult',
      title: 'Broadcast Consultation — Turn Your Event Into a Broadcast Experience',
      titleAr: 'استشارات البث — حوّل فعاليتك إلى تجربة بث احترافية',
      body: 'Planning a concert, conference, or cultural showcase? Schedule an official broadcast consultation with ONE JUNUBI.',
      bodyAr: 'تخطط لحفل أو مؤتمر أو فعالية ثقافية؟ احجز استشارة بث رسمية مع فريق ONE JUNUBI.',
      kind: 'event',
      linkUrl: 'https://wa.me/201149483721',
      imageUrl: '/assets/aistudio/ONE_JUNUBI_Announcement_Banner_ae1c13aa.png',
    },
    {
      id: 'ann-artist-promo',
      title: '10% Off Artist Promotion — Spotlight Your Music',
      titleAr: 'خصم 10% على ترويج الفنانين — أبرز موسيقاك للعالم',
      body: 'Give your music release global reach across ONE JUNUBI Music, social channels, and featured radio highlights.',
      bodyAr: 'امنح إصدارك الموسيقي انتشاراً عالمياً عبر منصة ONE JUNUBI وحساباتها الرسمية.',
      kind: 'ad',
      linkUrl: 'https://wa.me/201149483721',
      imageUrl: '/assets/aistudio/ONE_JUNUBI_Sale_Banner_094ae8f4.png',
    },
    {
      id: 'ann-new-year',
      title: 'New Year Sale — Happy New Year from ONE JUNUBI',
      titleAr: 'عروض العام الجديد — كل عام وأنتم بخير من ONE JUNUBI',
      body: 'Celebrate the new season with special rates on creative media, audio production, and promotion packages.',
      bodyAr: 'احتفل بالعام الجديد مع عروض خاصة على باقات الإنتاج الإعلامي والصوتي والترويج.',
      kind: 'announcement',
      linkUrl: 'https://wa.me/201149483721',
      imageUrl: '/assets/aistudio/ONE_JUNUBI_New_Year_Banner_dde235e7.png',
    },
  ];
  const insertOfficialBanner = db.prepare(`
    INSERT OR IGNORE INTO announcements (id, title, title_ar, body, body_ar, kind, link_url, image_url, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  for (const b of officialBanners) {
    insertOfficialBanner.run(b.id, b.title, b.titleAr, b.body, b.bodyAr, b.kind, b.linkUrl, b.imageUrl, now);
  }

  // Upgrade Official ONE JUNUBI Anthem config to the real supplied MP3 master & poster artwork (never overwriting custom owner edits)
  const existingAnthem = getKvSetting<Record<string, unknown> | null>(db, 'official_anthem', null);
  const usingLegacyAnthem =
    !existingAnthem ||
    !existingAnthem.audioOrVideoUrl ||
    String(existingAnthem.audioOrVideoUrl).includes('asurahosting.com');
  if (usingLegacyAnthem) {
    setKvSetting(db, 'official_anthem', {
      title: 'ONE JUNUBI — Official Anthem',
      titleAr: 'النشيد الرسمي لمنصة ون جنوبي',
      artist: 'ONE JUNUBI Official Sound · Cairo & Juba',
      summary: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME — Official anthem master streaming in stereo HD.',
      summaryAr: 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد — النشيد الرسمي الأصلي لمنصة ون جنوبي.',
      audioOrVideoUrl: '/assets/aistudio/ONE_JUNUBI_9204ddf5.mp3',
      playbackKind: 'audio',
      youtubeId: '',
      posterUrl: '/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png',
      isDownloadable: false,
      updatedAt: now,
    });
  }

  // Mark explicitly open-license cinema works as safely downloadable
  db.prepare(
    "UPDATE media_items SET is_downloadable = 1 WHERE id IN ('mov-tears-of-steel', 'mov-sintel', 'ser-cosmos-open') AND is_downloadable = 0",
  ).run();
  db.prepare(
    "UPDATE universe_items SET is_downloadable = 1 WHERE playback_url LIKE 'https://archive.org/download/%' AND playback_kind = 'mp4' AND is_downloadable = 0",
  ).run();

  // Seed authorized ONE JUNUBI Event Ticketing & Cultural Reservations if empty
  const ticketCount = (db.prepare('SELECT COUNT(*) AS cnt FROM event_tickets').get() as { cnt: number }).cnt;
  if (ticketCount === 0) {
    const insertTicket = db.prepare(`
      INSERT OR IGNORE INTO event_tickets (
        id, event_title, event_title_ar, event_date, venue, country, category,
        ticket_status, price_label, official_ticket_url, available_count, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    insertTicket.run(
      'tkt-onejunubi-cairo-2026',
      'ONE JUNUBI Diaspora Cultural & Music Night — Cairo',
      'أمسية ONE JUNUBI الثقافية والموسيقية — القاهرة',
      '2026-06-20',
      'Cairo Community Cultural Hall',
      'Egypt',
      'music',
      'one_junubi_reservation',
      'Community RSVP (Free Pass)',
      'https://wa.me/201149483721',
      200,
      now,
    );
    insertTicket.run(
      'tkt-caf-matchday-guide',
      'CAF Interclub & African Football Official Ticketing Portal',
      'البوابة الرسمية لتذاكر بطولات الاتحاد الأفريقي لكرة القدم',
      '2026-05-15',
      'Host Stadiums Across Africa',
      'Pan-African',
      'sports',
      'official_partner',
      'Official Federation Box Office',
      'https://www.cafonline.com/',
      0,
      now,
    );
  }

  // Truthful South Sudan Radio & TV repairs (verified from live HTTP checks & official websites)
  db.prepare(`
    UPDATE universe_items
    SET source_url = 'https://unmiss.unmissions.org/radio-miraya',
        summary = 'United Nations Mission in South Sudan (UNMISS) FM news & peace broadcast. Official UNMISS portal.',
        updated_at = ?
    WHERE LOWER(title) LIKE '%radio miraya%' AND region = 'south_sudan'
  `).run(now);

  db.prepare(`
    UPDATE universe_items
    SET source_url = 'https://reachingmankind.org/',
        playback_url = '',
        playback_kind = 'external',
        is_playable = 0,
        stream_health = 'failed',
        failure_reason = 'Direct Zeno stream returned HTTP 401; linked to official broadcaster website.',
        last_checked_at = ?,
        updated_at = ?
    WHERE LOWER(title) LIKE '%rmc imprint%'
  `).run(now, now);

  // Add missing South Sudan stations transparently (external_only where direct audio stream requires official site)
  const insertSSStation = db.prepare(`
    INSERT OR IGNORE INTO universe_items (
      id, external_id, dedup_hash, domain, media_type, content_format, genres_json,
      sub_category, title, title_ar, summary, summary_ar,
      region, country, country_ar, language, creator_or_publisher, source_provider,
      source_url, playback_url, youtube_id, playback_kind, is_playable, is_live,
      stream_health, last_checked_at, thumbnail_url, published_at, event_date,
      location_text, watch_providers_json, metric_label, metric_value,
      is_trending, is_featured, is_approved, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, 'radio', 'RADIO', 'directory_only', '["Live Radio"]', ?, ?, ?, ?, ?, 'south_sudan', 'South Sudan', 'جنوب السودان', ?, ?, ?, ?, '', '', 'external', 0, 1, 'external_only', ?, '', ?, '', ?, ?, 'Official Directory', NULL, 0, 0, 1, 1, ?, ?)
  `);
  insertSSStation.run(
    'uni-ss-access-yei',
    'ss-access-radio-yei',
    'radio::access radio yei 88.8 fm::radioyei.org',
    'South Sudan Regional Radio',
    'Access Radio 88.8 FM — Yei',
    'إذاعة أكسس 88.8 إف إم — ياي',
    'Community information, peacebuilding, and local programming in Yei River County, South Sudan.',
    'برامج مجتمعية ومحلية من مقاطعة ياي بجنوب السودان.',
    'English / Arabic / Kakwa',
    'Access Radio Yei',
    'Official Station Portal',
    'https://radioyei.org/',
    now,
    now,
    'Yei, South Sudan',
    '["Official Station Website"]',
    now,
    now,
  );
  insertSSStation.run(
    'uni-ss-radio-maria',
    'ss-radio-maria-juba',
    'radio::radio maria south sudan juba::radiomaria.org',
    'South Sudan Community Radio',
    'Radio Maria South Sudan — Juba',
    'إذاعة ماريا جنوب السودان — جوبا',
    'Faith and community broadcast serving Juba and South Sudan listeners via official Radio Maria network.',
    'بث إذاعي مجتمعي من جوبا عبر شبكة راديو ماريا الرسمية.',
    'English / Bari / Arabic',
    'Radio Maria South Sudan',
    'World Radio Directory',
    'https://www.radiomaria.org/',
    now,
    now,
    'Juba, South Sudan',
    '["Official Network Portal"]',
    now,
    now,
  );
}

export function getKvSetting<T>(db: DatabaseSync, key: string, fallback: T): T {
  const row = db.prepare('SELECT value_json FROM kv_settings WHERE key = ?').get(key) as { value_json: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

export function setKvSetting(db: DatabaseSync, key: string, value: unknown): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO kv_settings (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), now);
}

export interface AppliedMigration {
  id: string;
  description: string;
  appliedAt: string;
}

export function getAppliedMigrations(db: DatabaseSync): AppliedMigration[] {
  const rows = db
    .prepare('SELECT id, description, applied_at AS appliedAt FROM schema_migrations ORDER BY id ASC')
    .all() as { id: string; description: string; appliedAt: string }[];
  return rows;
}

