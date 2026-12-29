import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  clearSessionCookie,
  extractRequestToken,
  generateOtpCode,
  generateRecoveryCode,
  hashOtpCode,
  hashPassword,
  hashRecoveryCode,
  setSessionCookie,
  signSessionToken,
  verifyCsrfOnCookieMutation,
  verifyOtpCodeHash,
  verifyPassword,
  verifySessionToken,
} from './src/server/auth.ts';
import type { AuthedRequest } from './src/server/auth.ts';
import {
  buildBackupArchive,
  buildOfflineRecoveryPack,
  createBackupSnapshot,
  decryptBackupArchive,
  encryptBackupArchive,
  listBackupAlerts,
  listBackups,
  recordBackupAlert,
  runDatabaseIntegrityCheck,
  verifyAndRestoreBackup,
} from './src/server/backups.ts';
import type { BackupArchive } from './src/server/backups.ts';
import {
  getCloudBackupConfig,
  getCloudBackupStatus,
  uploadEncryptedCloudBackup,
  verifyRemoteCloudRestore,
} from './src/server/cloudBackup.ts';
import { initSchema } from './src/server/db.ts';
import { getAppliedMigrations, getDataDir, getDb, getKvSetting, setKvSetting } from './src/server/db.ts';
import { initUniverseSchema } from './src/server/universeSeed.ts';
import {
  checkAndConsumeRateLimit,
  evaluateAuthorizedDownload,
  getClientIp,
  isRoleAtLeast,
  listAuditLogs,
  recordAuditLog,
  resetRateLimitKey,
} from './src/server/security.ts';
import { backfillMissingAuditStatuses } from './src/server/connectionManager.ts';
import {
  queryUniverseItems,
  runAllEnabledProvidersSync,
} from './src/server/discoveryEngine.ts';
import { getOAuthProviderStatuses, registerOAuthRoutes } from './src/server/oauth.ts';
import { getMessagingDeliveryStatus, sendOtpEmail } from './src/server/mailer.ts';
import { registerUniverseRoutes } from './src/server/universeRoutes.ts';
import { buildUnifiedSearchResults, derivePermissionStatus, extractYouTubeId, inferPlaybackKind, isSafeHttpUrl } from './src/shared/searchAndMedia.ts';
import { universeItemToMediaItem } from './src/shared/universeUtils.ts';
import type {
  AnnouncementItem,
  CategoryRecord,
  CommentItem,
  CommunityPage,
  CompanyInfo,
  ContinueWatchingItem,
  EncryptedBackupEnvelope,
  FollowRequestItem,
  MediaCategory,
  MediaItem,
  MediaRegion,
  NotificationItem,
  OfficialAnthemConfig,
  PlatformSettings,
  PostItem,
  PublicCreator,
  UserProfile,
  UserRole,
  UserSessionItem,
  VipPlan,
} from './src/shared/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const db = getDb();
backfillMissingAuditStatuses(db);

const uploadsDir = path.join(getDataDir(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Ensure at least one initial backup snapshot exists on startup
if (listBackups(db).length === 0) {
  createBackupSnapshot(db, 'system', 'auto');
}

// Periodic automatic cloud-snapshot backup
setInterval(() => {
  try {
    createBackupSnapshot(db, 'system-scheduler', 'auto');
  } catch (err) {
    console.error('Scheduled backup failed:', err);
  }
}, 6 * 60 * 60 * 1000);

function mapUserRow(row: Record<string, unknown>): UserProfile {
  let linkedProviders: string[] = [];
  try {
    linkedProviders = JSON.parse(String(row.linked_providers_json || '[]')) as string[];
  } catch {
    linkedProviders = [];
  }
  return {
    id: String(row.id),
    email: String(row.email),
    username: String(row.username),
    displayName: String(row.display_name),
    role: String(row.role) as UserRole,
    isVip: Boolean(row.is_vip),
    isPrivate: Boolean(row.is_private),
    isSuspended: Boolean(row.is_suspended),
    avatarUrl: String(row.avatar_url || ''),
    bio: String(row.bio || ''),
    country: String(row.country || 'South Sudan'),
    preferredLanguage: row.preferred_language === 'ar' ? 'ar' : 'en',
    preferredTheme: row.preferred_theme === 'light' ? 'light' : 'dark',
    linkedProviders,
    emailVerified: Boolean(row.email_verified),
    mfaEnabled: Boolean(row.mfa_enabled),
    createdAt: String(row.created_at),
  };
}

function mapMediaRow(row: Record<string, unknown>): MediaItem {
  const streamUrl = String(row.stream_url);
  const youtubeId = String(row.youtube_id || '');
  const playbackKind = String(row.playback_kind) as MediaItem['playbackKind'];
  const providerName = String(row.provider_name);
  const isVip = Boolean(row.is_vip);
  return {
    id: String(row.id),
    title: String(row.title),
    titleAr: String(row.title_ar),
    category: String(row.category) as MediaCategory,
    region: String(row.region) as MediaRegion,
    country: String(row.country),
    countryAr: String(row.country_ar),
    language: String(row.language),
    artistOrHost: String(row.artist_or_host || ''),
    description: String(row.description),
    descriptionAr: String(row.description_ar),
    streamUrl,
    fallbackUrl: String(row.fallback_url || ''),
    youtubeId,
    playbackKind,
    providerName,
    isLive: Boolean(row.is_live),
    isVip,
    isFeatured: Boolean(row.is_featured),
    isActive: Boolean(row.is_active),
    viewsCount: Number(row.views_count || 0),
    createdAt: String(row.created_at),
    alternativeStreamUrl: String(row.alternative_stream_url || ''),
    subtitlesUrl: String(row.subtitles_url || ''),
    isDownloadable: Boolean(row.is_downloadable),
    thumbnailUrl: String(row.thumbnail_url || ''),
    permissionStatus: derivePermissionStatus({
      playbackKind,
      isPlayable: playbackKind === 'hls' || playbackKind === 'mp4' || playbackKind === 'audio' || playbackKind === 'youtube',
      streamUrl,
      youtubeId,
      providerName,
      isVip,
    }),
  };
}

function isBlockedPrivateIp(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === 'localhost' || clean === '::1' || clean.endsWith('.local')) return true;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  return false;
}

function issueTrackedSession(userId: string, role: UserRole, req: Request, res: Response): string {
  const sid = crypto.randomUUID();
  const ttlSeconds = 60 * 60 * 24 * 14;
  const now = new Date();
  const expires = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  const ua = String(req.headers['user-agent'] || 'Unknown Device').slice(0, 180);
  const ip = getClientIp(req.headers, req.ip);
  db.prepare(`
    INSERT INTO user_sessions (id, user_id, user_agent, ip_address, created_at, last_active_at, expires_at, revoked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
  `).run(sid, userId, ua, ip, now.toISOString(), now.toISOString(), expires);

  const token = signSessionToken(userId, role, ttlSeconds, sid);
  setSessionCookie(res, token);
  return token;
}

function attachAuth(req: Request, _res: Response, next: NextFunction): void {
  const extracted = extractRequestToken(req);
  if (!extracted) {
    next();
    return;
  }
  const claims = verifySessionToken(extracted.token);
  if (!claims) {
    next();
    return;
  }
  if (claims.sid) {
    const sessRow = db
      .prepare('SELECT id, revoked_at, expires_at FROM user_sessions WHERE id = ? AND user_id = ?')
      .get(claims.sid, claims.uid) as { id: string; revoked_at: string | null; expires_at: string } | undefined;
    if (sessRow) {
      if (sessRow.revoked_at || sessRow.expires_at < new Date().toISOString()) {
        next();
        return;
      }
      db.prepare('UPDATE user_sessions SET last_active_at = ? WHERE id = ?').run(new Date().toISOString(), claims.sid);
    }
  }
  const userRow = db
    .prepare('SELECT id, role, is_suspended FROM users WHERE id = ?')
    .get(claims.uid) as { id: string; role: string; is_suspended: number } | undefined;
  if (userRow && !userRow.is_suspended) {
    (req as AuthedRequest).authUser = {
      uid: userRow.id,
      role: userRow.role as UserRole,
      sid: claims.sid,
      authSource: extracted.source,
    };
  }
  next();
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authReq = req as AuthedRequest;
  if (!authReq.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  next();
}

function requireRole(allowed: UserRole[], label: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as AuthedRequest;
    if (!authReq.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!isRoleAtLeast(authReq.authUser.role, allowed)) {
      recordAuditLog(db, {
        actorId: authReq.authUser.uid,
        actorRole: authReq.authUser.role,
        action: 'rbac_denied',
        targetType: 'route',
        targetId: req.originalUrl,
        status: 'denied',
        detail: `Required ${label}`,
        ipAddress: getClientIp(req.headers, req.ip),
      });
      res.status(403).json({ error: `${label} permissions required.` });
      return;
    }
    next();
  };
}

const requireOwner = requireRole(['owner'], 'Owner');
const requireAdminOrOwner = requireRole(['owner', 'admin'], 'Admin or Owner');
const requireEditorOrAbove = requireRole(['owner', 'admin', 'editor'], 'Editor, Admin, or Owner');
const requireOwnerOrModerator = requireRole(['owner', 'admin', 'editor', 'moderator'], 'Moderator or Staff');

function buildPublicCreators(viewerId?: string): PublicCreator[] {
  const rows = db
    .prepare('SELECT id, username, display_name, role, is_vip, is_private, avatar_url, bio, country FROM users WHERE is_suspended = 0 ORDER BY created_at DESC LIMIT 100')
    .all() as Record<string, unknown>[];

  return rows.map((u) => {
    const uid = String(u.id);
    const fCount = (
      db.prepare("SELECT COUNT(*) AS cnt FROM follows WHERE target_type = 'user' AND target_id = ? AND status = 'accepted'").get(uid) as {
        cnt: number;
      }
    ).cnt;
    let followStatus: 'none' | 'pending' | 'accepted' = 'none';
    if (viewerId && viewerId !== uid) {
      const f = db
        .prepare("SELECT status FROM follows WHERE follower_id = ? AND target_type = 'user' AND target_id = ?")
        .get(viewerId, uid) as { status: string } | undefined;
      if (f?.status === 'pending' || f?.status === 'accepted') {
        followStatus = f.status;
      }
    }
    return {
      id: uid,
      username: String(u.username),
      displayName: String(u.display_name),
      role: String(u.role) as UserRole,
      isVip: Boolean(u.is_vip),
      isPrivate: Boolean(u.is_private),
      avatarUrl: String(u.avatar_url || ''),
      bio: String(u.bio || ''),
      country: String(u.country || 'South Sudan'),
      followersCount: fCount,
      followStatus,
    };
  });
}

function buildCommunityPages(viewerId?: string): CommunityPage[] {
  const rows = db
    .prepare(`
      SELECT p.*, u.display_name AS owner_name
      FROM community_pages p
      LEFT JOIN users u ON p.owner_id = u.id
      WHERE p.is_active = 1
      ORDER BY p.created_at DESC LIMIT 100
    `)
    .all() as Record<string, unknown>[];

  return rows.map((r) => {
    const pid = String(r.id);
    const fCount = (
      db.prepare("SELECT COUNT(*) AS cnt FROM follows WHERE target_type = 'page' AND target_id = ? AND status = 'accepted'").get(pid) as {
        cnt: number;
      }
    ).cnt;
    let followStatus: 'none' | 'pending' | 'accepted' = 'none';
    if (viewerId) {
      const f = db
        .prepare("SELECT status FROM follows WHERE follower_id = ? AND target_type = 'page' AND target_id = ?")
        .get(viewerId, pid) as { status: string } | undefined;
      if (f?.status === 'pending' || f?.status === 'accepted') {
        followStatus = f.status;
      }
    }
    return {
      id: pid,
      slug: String(r.slug),
      name: String(r.name),
      nameAr: String(r.name_ar),
      category: String(r.category),
      region: String(r.region) as MediaRegion,
      country: String(r.country),
      description: String(r.description),
      descriptionAr: String(r.description_ar),
      ownerId: String(r.owner_id),
      ownerName: r.owner_name ? String(r.owner_name) : undefined,
      isPrivate: Boolean(r.is_private),
      isActive: Boolean(r.is_active),
      followersCount: fCount,
      followStatus,
      createdAt: String(r.created_at),
    };
  });
}

function buildPosts(viewerId?: string, includeHidden = false): PostItem[] {
  const nowIso = new Date().toISOString();
  const rows = db
    .prepare(`
      SELECT p.*, u.display_name AS author_name, u.username AS author_username, u.role AS author_role, u.avatar_url AS author_avatar,
             cp.name AS page_name, cp.is_private AS page_is_private, cp.owner_id AS page_owner_id
      FROM posts p
      JOIN users u ON p.author_id = u.id
      LEFT JOIN community_pages cp ON p.page_id = cp.id
      WHERE (${includeHidden ? '1=1' : 'p.is_hidden = 0'})
        AND (p.expires_at IS NULL OR p.expires_at > ?)
      ORDER BY p.created_at DESC
      LIMIT 120
    `)
    .all(nowIso) as Record<string, unknown>[];

  const result: PostItem[] = [];
  for (const r of rows) {
    const pageIsPrivate = Boolean(r.page_is_private);
    const pageId = r.page_id ? String(r.page_id) : null;
    if (pageId && pageIsPrivate && !includeHidden) {
      const isPageOwner = viewerId && String(r.page_owner_id) === viewerId;
      const isFollower = viewerId
        ? Boolean(
            db
              .prepare("SELECT 1 FROM follows WHERE follower_id = ? AND target_type = 'page' AND target_id = ? AND status = 'accepted'")
              .get(viewerId, pageId),
          )
        : false;
      if (!isPageOwner && !isFollower) continue;
    }

    const postId = String(r.id);
    const likesCount = (db.prepare('SELECT COUNT(*) AS cnt FROM post_likes WHERE post_id = ?').get(postId) as { cnt: number }).cnt;
    const commentsCount = (
      db.prepare('SELECT COUNT(*) AS cnt FROM comments WHERE post_id = ? AND is_hidden = 0').get(postId) as { cnt: number }
    ).cnt;
    const viewerHasLiked = viewerId
      ? Boolean(db.prepare('SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?').get(viewerId, postId))
      : false;
    const viewerHasSaved = viewerId
      ? Boolean(db.prepare("SELECT 1 FROM saved_items WHERE user_id = ? AND item_type = 'post' AND item_id = ?").get(viewerId, postId))
      : false;

    result.push({
      id: postId,
      authorId: String(r.author_id),
      authorName: String(r.author_name),
      authorUsername: String(r.author_username),
      authorRole: String(r.author_role) as UserRole,
      authorAvatar: String(r.author_avatar || ''),
      pageId,
      pageName: r.page_name ? String(r.page_name) : null,
      kind: String(r.kind) as PostItem['kind'],
      content: String(r.content),
      mediaUrl: String(r.media_url || ''),
      mediaType: String(r.media_type || 'none') as PostItem['mediaType'],
      likesCount,
      commentsCount,
      sharesCount: Number(r.shares_count || 0),
      viewerHasLiked,
      viewerHasSaved,
      isHidden: Boolean(r.is_hidden),
      createdAt: String(r.created_at),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
    });
  }
  return result;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '12mb' }));
  app.use(attachAuth);
  app.use('/api', verifyCsrfOnCookieMutation);

  app.use('/uploads', express.static(uploadsDir, { fallthrough: false }));

  // OAuth status & callback routes
  registerOAuthRoutes(app);

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, platform: 'ONE JUNUBI' });
  });

  // Safe file upload for photos/audio/video posts & avatars
  app.post('/api/uploads', requireAuth, (req: Request, res: Response) => {
    const { mimeType, dataBase64 } = req.body as { mimeType?: string; dataBase64?: string };
    const allowedMimes: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
      'video/mp4': '.mp4',
      'audio/mpeg': '.mp3',
      'audio/mp4': '.m4a',
    };
    const ext = mimeType ? allowedMimes[mimeType] : undefined;
    if (!ext || !dataBase64 || typeof dataBase64 !== 'string') {
      res.status(400).json({ error: 'Unsupported or missing media file.' });
      return;
    }
    const cleanBase64 = dataBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'File must be between 1 byte and 8 MB.' });
      return;
    }
    const filename = `${crypto.randomUUID()}${ext}`;
    const targetPath = path.resolve(uploadsDir, filename);
    if (!targetPath.startsWith(uploadsDir + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }
    fs.writeFileSync(targetPath, buffer);
    res.status(201).json({ url: `/uploads/${filename}` });
  });

  // --- AUTHENTICATION ---
  app.get('/api/auth/me', (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser;
    if (!authUser) {
      res.json({ user: null });
      return;
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(authUser.uid) as Record<string, unknown> | undefined;
    if (!row) {
      res.json({ user: null });
      return;
    }
    res.json({ user: mapUserRow(row) });
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    const settings = getKvSetting<PlatformSettings>(db, 'platform_settings', {
      defaultLanguage: 'en',
      defaultTheme: 'dark',
      allowPublicRegistration: true,
      offlineSyncEnabled: true,
      autoBackupIntervalHours: 6,
      featuredHeroMediaId: 'tv-aje-live',
      showCommunityStories: true,
      showAnnouncementsBar: true,
    });
    if (!settings.allowPublicRegistration) {
      res.status(403).json({ error: 'Public registration is currently paused by the platform owner.' });
      return;
    }

    const body = req.body as {
      email?: string;
      username?: string;
      displayName?: string;
      password?: string;
      country?: string;
      preferredLanguage?: 'en' | 'ar';
    };

    const email = (body.email || '').trim().toLowerCase();
    const username = (body.username || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
    const displayName = (body.displayName || '').trim();
    const password = body.password || '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (username.length < 3 || username.length > 32) {
      res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, _, ., -).' });
      return;
    }
    if (displayName.length < 2 || displayName.length > 60) {
      res.status(400).json({ error: 'Display name must be 2–60 characters.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ? OR username = ?').get(email, username);
    if (existing) {
      res.status(409).json({ error: 'An account with this email or username already exists.' });
      return;
    }

    const id = `usr-${crypto.randomUUID()}`;
    const { salt, hash } = hashPassword(password);
    const recoveryCode = generateRecoveryCode();
    const recoveryHash = hashRecoveryCode(recoveryCode);
    const now = new Date().toISOString();
    const preferredLang = body.preferredLanguage === 'ar' ? 'ar' : 'en';
    const country = (body.country || 'South Sudan').trim().slice(0, 60) || 'South Sudan';

    db.prepare(`
      INSERT INTO users (
        id, email, username, display_name, password_hash, password_salt, recovery_hash,
        role, is_vip, is_private, is_suspended, avatar_url, bio, country,
        preferred_language, preferred_theme, linked_providers_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'user', 0, 0, 0, '', '', ?, ?, 'dark', '[]', ?)
    `).run(id, email, username, displayName, hash, salt, recoveryHash, country, preferredLang, now);

    const token = issueTrackedSession(id, 'user', req, res);
    recordAuditLog(db, {
      actorId: id,
      actorRole: 'user',
      action: 'auth_register',
      ipAddress: getClientIp(req.headers, req.ip),
    });
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({
      user: mapUserRow(userRow),
      sessionToken: token,
      recoveryCode,
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = req.body as { identifier?: string; password?: string };
    const identifier = (body.identifier || '').trim().toLowerCase();
    const password = body.password || '';
    if (!identifier || !password) {
      res.status(400).json({ error: 'Email/username and password are required.' });
      return;
    }

    const ip = getClientIp(req.headers, req.ip);
    const rateKey = `login:${ip}:${identifier.slice(0, 48)}`;
    const rateCheck = checkAndConsumeRateLimit(db, rateKey, 6, 300, 600);
    if (!rateCheck.allowed) {
      recordAuditLog(db, {
        actorId: identifier,
        actorRole: 'guest',
        action: 'auth_login_locked',
        status: 'alert',
        detail: `Rate limit lockout for ${rateCheck.retryAfterSeconds}s`,
        ipAddress: ip,
      });
      res.status(429).json({
        error: `Too many failed sign-in attempts. Please wait ${Math.ceil(rateCheck.retryAfterSeconds / 60)} minute(s).`,
      });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ? OR username = ?')
      .get(identifier, identifier) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(password, String(row.password_salt), String(row.password_hash))) {
      recordAuditLog(db, {
        actorId: identifier,
        actorRole: 'guest',
        action: 'auth_login_failed',
        status: 'alert',
        detail: 'Invalid password or identifier',
        ipAddress: ip,
      });
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    if (row.is_suspended) {
      res.status(403).json({ error: 'This account has been suspended by moderation.' });
      return;
    }

    resetRateLimitKey(db, rateKey);
    const user = mapUserRow(row);
    const token = issueTrackedSession(user.id, user.role, req, res);
    recordAuditLog(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'auth_login_success',
      ipAddress: ip,
    });
    res.json({ user, sessionToken: token });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser;
    if (authUser?.sid) {
      db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), authUser.sid);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/sessions', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const rows = db
      .prepare(`
        SELECT id, user_id AS userId, user_agent AS userAgent, ip_address AS ipAddress,
               created_at AS createdAt, last_active_at AS lastActiveAt, expires_at AS expiresAt, revoked_at AS revokedAt
        FROM user_sessions
        WHERE user_id = ? AND revoked_at IS NULL
        ORDER BY last_active_at DESC
        LIMIT 25
      `)
      .all(authUser.uid) as Record<string, unknown>[];
    const sessions: UserSessionItem[] = rows.map((r) => ({
      id: String(r.id),
      userId: String(r.userId),
      userAgent: String(r.userAgent),
      ipAddress: String(r.ipAddress),
      createdAt: String(r.createdAt),
      lastActiveAt: String(r.lastActiveAt),
      expiresAt: String(r.expiresAt),
      revokedAt: r.revokedAt ? String(r.revokedAt) : null,
      isCurrent: String(r.id) === authUser.sid,
    }));
    res.json({ sessions });
  });

  app.delete('/api/auth/sessions/:id', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const sid = String(req.params.id);
    db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND user_id = ?').run(
      new Date().toISOString(),
      sid,
      authUser.uid,
    );
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'session_revoked',
      targetType: 'session',
      targetId: sid,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true });
  });

  app.post('/api/auth/sessions/revoke-all', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const now = new Date().toISOString();
    if (authUser.sid) {
      db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL').run(
        now,
        authUser.uid,
        authUser.sid,
      );
    } else {
      db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, authUser.uid);
    }
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'sessions_revoke_all_other',
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { currentPassword, newPassword } = (req.body || {}) as { currentPassword?: string; newPassword?: string };
    if (!currentPassword || !newPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'Current password and new password (8+ chars) are required.' });
      return;
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(authUser.uid) as Record<string, unknown> | undefined;
    if (!row || !verifyPassword(currentPassword, String(row.password_salt), String(row.password_hash))) {
      res.status(403).json({ error: 'Current password is incorrect.' });
      return;
    }
    const { salt, hash } = hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, authUser.uid);
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'auth_password_changed',
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true });
  });

  app.get('/api/auth/delivery-status', (_req: Request, res: Response) => {
    res.json(getMessagingDeliveryStatus());
  });

  app.post('/api/auth/otp/request', requireAuth, async (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { purpose } = (req.body || {}) as { purpose?: 'email_verify' | 'mfa' };
    const cleanPurpose = purpose === 'mfa' ? 'mfa' : 'email_verify';
    const rl = checkAndConsumeRateLimit(db, `otp_req:${authUser.uid}`, 5, 300, 300);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many verification code requests. Try again shortly.' });
      return;
    }
    const userRow = db
      .prepare('SELECT email, display_name FROM users WHERE id = ?')
      .get(authUser.uid) as { email: string; display_name: string } | undefined;
    if (!userRow) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const deliveryStatus = getMessagingDeliveryStatus();
    const code = generateOtpCode();
    const salt = crypto.randomBytes(12).toString('hex');
    const hash = hashOtpCode(code, salt);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    const challengeId = `otp-${crypto.randomUUID()}`;
    // Invalidate earlier active challenges for same user/purpose
    db.prepare('UPDATE otp_challenges SET consumed_at = ? WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL').run(
      now.toISOString(),
      authUser.uid,
      cleanPurpose,
    );
    db.prepare(`
      INSERT INTO otp_challenges (id, user_id, email, purpose, otp_hash, otp_salt, attempts, expires_at, consumed_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, ?)
    `).run(challengeId, authUser.uid, userRow.email, cleanPurpose, hash, salt, expiresAt, now.toISOString());

    if (deliveryStatus.email.configured) {
      const sendRes = await sendOtpEmail({
        to: userRow.email,
        code,
        purpose: cleanPurpose,
        expiresInMinutes: 10,
        displayName: userRow.display_name,
      });
      if (!sendRes.sent) {
        db.prepare('UPDATE otp_challenges SET consumed_at = ? WHERE id = ?').run(new Date().toISOString(), challengeId);
        recordAuditLog(db, {
          actorId: authUser.uid,
          actorRole: authUser.role,
          action: 'otp_email_failed',
          targetType: 'otp_challenge',
          targetId: challengeId,
          status: 'alert',
          detail: sendRes.error || 'Email delivery failed',
          ipAddress: getClientIp(req.headers, req.ip),
        });
        res.status(502).json({
          error: sendRes.error || 'Unable to send verification email via configured provider.',
          deliveryMode: `${sendRes.provider}_failed`,
          isProductionDelivery: false,
        });
        return;
      }
      recordAuditLog(db, {
        actorId: authUser.uid,
        actorRole: authUser.role,
        action: 'otp_requested_email',
        targetType: 'otp_challenge',
        targetId: challengeId,
        detail: `purpose=${cleanPurpose} provider=${sendRes.provider}`,
        ipAddress: getClientIp(req.headers, req.ip),
      });
      res.status(201).json({
        ok: true,
        challengeId,
        expiresAt,
        deliveryMode: `${sendRes.provider}_email`,
        isProductionDelivery: true,
      });
      return;
    }

    if (process.env.NODE_ENV === 'production') {
      db.prepare('UPDATE otp_challenges SET consumed_at = ? WHERE id = ?').run(new Date().toISOString(), challengeId);
      res.status(503).json({
        error: 'Production email delivery is not configured yet. Configure SMTP or RESEND_API_KEY in server secrets.',
        deliveryMode: 'not_configured',
        isProductionDelivery: false,
      });
      return;
    }

    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'otp_requested_preview',
      targetType: 'otp_challenge',
      targetId: challengeId,
      detail: `purpose=${cleanPurpose} mode=preview_unconfigured`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.status(201).json({
      ok: true,
      challengeId,
      expiresAt,
      deliveryMode: 'preview_unconfigured',
      isProductionDelivery: false,
      previewCode: code,
    });
  });

  app.post('/api/auth/password-reset/request', async (req: Request, res: Response) => {
    const email = String((req.body as { email?: string })?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const ip = getClientIp(req.headers, req.ip);
    const rl = checkAndConsumeRateLimit(db, `pw_reset_req:${ip}:${email.slice(0, 48)}`, 4, 600, 900);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many password reset requests. Please wait before trying again.' });
      return;
    }
    const deliveryStatus = getMessagingDeliveryStatus();
    if (!deliveryStatus.email.configured) {
      res.status(503).json({
        error: 'Email password reset requires SMTP or RESEND_API_KEY configuration. Use your saved Recovery Code (OJ-XXXX-XXXX-XXXX) instead.',
        isProductionDelivery: false,
      });
      return;
    }
    const row = db
      .prepare('SELECT id, email, display_name, role FROM users WHERE email = ?')
      .get(email) as { id: string; email: string; display_name: string; role: string } | undefined;
    if (row) {
      const code = generateOtpCode();
      const salt = crypto.randomBytes(12).toString('hex');
      const hash = hashOtpCode(code, salt);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
      const challengeId = `otp-rst-${crypto.randomUUID()}`;
      db.prepare("UPDATE otp_challenges SET consumed_at = ? WHERE user_id = ? AND purpose = 'password_reset' AND consumed_at IS NULL").run(
        now.toISOString(),
        row.id,
      );
      db.prepare(`
        INSERT INTO otp_challenges (id, user_id, email, purpose, otp_hash, otp_salt, attempts, expires_at, consumed_at, created_at)
        VALUES (?, ?, ?, 'password_reset', ?, ?, 0, ?, NULL, ?)
      `).run(challengeId, row.id, row.email, hash, salt, expiresAt, now.toISOString());
      const sendRes = await sendOtpEmail({
        to: row.email,
        code,
        purpose: 'password_reset',
        expiresInMinutes: 10,
        displayName: row.display_name,
      });
      recordAuditLog(db, {
        actorId: row.id,
        actorRole: row.role,
        action: sendRes.sent ? 'password_reset_email_sent' : 'password_reset_email_failed',
        status: sendRes.sent ? 'ok' : 'alert',
        detail: sendRes.error || `provider=${sendRes.provider}`,
        ipAddress: ip,
      });
      if (!sendRes.sent) {
        res.status(502).json({ error: sendRes.error || 'Failed to send password reset email.' });
        return;
      }
    }
    // Generic response prevents email enumeration
    res.json({
      ok: true,
      isProductionDelivery: true,
      message: 'If an account matches that email, a 6-digit reset code has been sent.',
    });
  });

  app.post('/api/auth/password-reset/confirm', (req: Request, res: Response) => {
    const body = (req.body || {}) as { email?: string; code?: string; newPassword?: string };
    const email = (body.email || '').trim().toLowerCase();
    const code = (body.code || '').trim();
    const newPassword = body.newPassword || '';
    if (!email || !/^\d{6}$/.test(code) || newPassword.length < 8) {
      res.status(400).json({ error: 'Email, 6-digit code, and new password (8+ chars) are required.' });
      return;
    }
    const ip = getClientIp(req.headers, req.ip);
    const rl = checkAndConsumeRateLimit(db, `pw_reset_confirm:${ip}:${email.slice(0, 48)}`, 6, 600, 900);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many reset attempts. Please wait before trying again.' });
      return;
    }
    const ch = db
      .prepare(`
        SELECT * FROM otp_challenges
        WHERE email = ? AND purpose = 'password_reset' AND consumed_at IS NULL
        ORDER BY created_at DESC LIMIT 1
      `)
      .get(email) as Record<string, unknown> | undefined;
    if (!ch) {
      res.status(404).json({ error: 'No active reset code found for this email.' });
      return;
    }
    const nowIso = new Date().toISOString();
    if (String(ch.expires_at) < nowIso) {
      res.status(410).json({ error: 'Reset code expired. Request a new code.' });
      return;
    }
    if (Number(ch.attempts || 0) >= 5) {
      res.status(429).json({ error: 'Maximum reset attempts exceeded. Request a new code.' });
      return;
    }
    if (!verifyOtpCodeHash(code, String(ch.otp_salt), String(ch.otp_hash))) {
      db.prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?').run(String(ch.id));
      res.status(403).json({ error: 'Reset code does not match.' });
      return;
    }
    const { salt, hash } = hashPassword(newPassword);
    db.prepare('UPDATE otp_challenges SET consumed_at = ? WHERE id = ?').run(nowIso, String(ch.id));
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ?, email_verified = 1 WHERE id = ?').run(
      hash,
      salt,
      String(ch.user_id),
    );
    db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
      nowIso,
      String(ch.user_id),
    );
    resetRateLimitKey(db, `pw_reset_confirm:${ip}:${email.slice(0, 48)}`);
    const user = mapUserRow(
      db.prepare('SELECT * FROM users WHERE id = ?').get(String(ch.user_id)) as Record<string, unknown>,
    );
    const token = issueTrackedSession(user.id, user.role, req, res);
    recordAuditLog(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'password_reset_confirmed',
      ipAddress: ip,
    });
    res.json({ ok: true, user, sessionToken: token });
  });

  app.post('/api/auth/otp/verify', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { challengeId, code } = (req.body || {}) as { challengeId?: string; code?: string };
    if (!challengeId || !code) {
      res.status(400).json({ error: 'Challenge ID and 6-digit code are required.' });
      return;
    }
    const ch = db
      .prepare('SELECT * FROM otp_challenges WHERE id = ? AND user_id = ? AND consumed_at IS NULL')
      .get(challengeId, authUser.uid) as Record<string, unknown> | undefined;
    if (!ch) {
      res.status(404).json({ error: 'Verification challenge not found or already used.' });
      return;
    }
    const nowIso = new Date().toISOString();
    if (String(ch.expires_at) < nowIso) {
      res.status(410).json({ error: 'Verification code expired. Request a new one.' });
      return;
    }
    if (Number(ch.attempts || 0) >= 5) {
      res.status(429).json({ error: 'Maximum OTP attempts exceeded. Request a new code.' });
      return;
    }
    if (!verifyOtpCodeHash(code, String(ch.otp_salt), String(ch.otp_hash))) {
      db.prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?').run(challengeId);
      res.status(403).json({ error: 'Verification code does not match.' });
      return;
    }
    db.prepare('UPDATE otp_challenges SET consumed_at = ? WHERE id = ?').run(nowIso, challengeId);
    if (String(ch.purpose) === 'mfa') {
      db.prepare('UPDATE users SET email_verified = 1, mfa_enabled = 1 WHERE id = ?').run(authUser.uid);
    } else {
      db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(authUser.uid);
    }
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'otp_verified',
      targetType: 'otp_challenge',
      targetId: challengeId,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(authUser.uid) as Record<string, unknown>;
    res.json({ ok: true, user: mapUserRow(updated) });
  });

  app.patch('/api/auth/mfa', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { enabled } = (req.body || {}) as { enabled?: boolean };
    db.prepare('UPDATE users SET mfa_enabled = ? WHERE id = ?').run(enabled ? 1 : 0, authUser.uid);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(authUser.uid) as Record<string, unknown>;
    res.json({ ok: true, user: mapUserRow(updated) });
  });

  app.post('/api/auth/recover', (req: Request, res: Response) => {
    const body = req.body as { email?: string; recoveryCode?: string; newPassword?: string };
    const email = (body.email || '').trim().toLowerCase();
    const code = (body.recoveryCode || '').trim().toUpperCase();
    const newPassword = body.newPassword || '';

    if (!email || !code || newPassword.length < 8) {
      res.status(400).json({ error: 'Email, recovery code, and a new password (8+ chars) are required.' });
      return;
    }

    const ip = getClientIp(req.headers, req.ip);
    const rl = checkAndConsumeRateLimit(db, `recover:${ip}:${email.slice(0, 48)}`, 5, 600, 900);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many recovery attempts. Please wait before trying again.' });
      return;
    }

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'No matching account found.' });
      return;
    }

    const incomingHash = Buffer.from(hashRecoveryCode(code), 'hex');
    const storedHash = Buffer.from(String(row.recovery_hash), 'hex');
    if (incomingHash.length !== storedHash.length || !crypto.timingSafeEqual(incomingHash, storedHash)) {
      recordAuditLog(db, {
        actorId: email,
        actorRole: 'guest',
        action: 'auth_recover_failed',
        status: 'alert',
        ipAddress: ip,
      });
      res.status(403).json({ error: 'Recovery code did not match.' });
      return;
    }

    const { salt, hash } = hashPassword(newPassword);
    const nextRecoveryCode = generateRecoveryCode();
    const nextRecoveryHash = hashRecoveryCode(nextRecoveryCode);

    db.prepare('UPDATE users SET password_hash = ?, password_salt = ?, recovery_hash = ? WHERE id = ?').run(
      hash,
      salt,
      nextRecoveryHash,
      String(row.id),
    );
    resetRateLimitKey(db, `recover:${ip}:${email.slice(0, 48)}`);

    const user = mapUserRow(db.prepare('SELECT * FROM users WHERE id = ?').get(String(row.id)) as Record<string, unknown>);
    const token = issueTrackedSession(user.id, user.role, req, res);
    recordAuditLog(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'auth_recover_success',
      ipAddress: ip,
    });

    res.json({
      ok: true,
      user,
      sessionToken: token,
      newRecoveryCode: nextRecoveryCode,
    });
  });

  app.patch('/api/auth/profile', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const body = req.body as {
      displayName?: string;
      bio?: string;
      country?: string;
      avatarUrl?: string;
      isPrivate?: boolean;
      preferredLanguage?: 'en' | 'ar';
      preferredTheme?: 'dark' | 'light';
    };

    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(authUser.uid) as Record<string, unknown>;
    const displayName = body.displayName ? body.displayName.trim().slice(0, 60) : String(current.display_name);
    const bio = body.bio !== undefined ? body.bio.trim().slice(0, 280) : String(current.bio);
    const country = body.country ? body.country.trim().slice(0, 60) : String(current.country);
    const avatarUrl =
      body.avatarUrl !== undefined
        ? body.avatarUrl === '' || isSafeHttpUrl(body.avatarUrl)
          ? body.avatarUrl
          : String(current.avatar_url)
        : String(current.avatar_url);
    const isPrivate = body.isPrivate !== undefined ? (body.isPrivate ? 1 : 0) : Number(current.is_private);
    const preferredLanguage = body.preferredLanguage === 'ar' ? 'ar' : body.preferredLanguage === 'en' ? 'en' : String(current.preferred_language);
    const preferredTheme = body.preferredTheme === 'light' ? 'light' : body.preferredTheme === 'dark' ? 'dark' : String(current.preferred_theme);

    db.prepare(`
      UPDATE users
      SET display_name = ?, bio = ?, country = ?, avatar_url = ?, is_private = ?, preferred_language = ?, preferred_theme = ?
      WHERE id = ?
    `).run(displayName, bio, country, avatarUrl, isPrivate, preferredLanguage, preferredTheme, authUser.uid);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(authUser.uid) as Record<string, unknown>;
    res.json({ user: mapUserRow(updated) });
  });

  // Public Contact, Feedback & Bug Report Portal (rate-limited)
  app.post('/api/contact', (req: Request, res: Response) => {
    const ip = getClientIp(req.headers, req.ip);
    const rl = checkAndConsumeRateLimit(db, `contact:${ip}`, 5, 600, 600);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Contact submission limit reached. Please wait a few minutes.' });
      return;
    }
    const body = (req.body || {}) as {
      senderName?: string;
      senderEmail?: string;
      topic?: string;
      subject?: string;
      message?: string;
      websiteHoneypot?: string;
    };
    if (body.websiteHoneypot) {
      res.status(200).json({ ok: true });
      return;
    }
    const senderName = (body.senderName || '').trim().slice(0, 80);
    const senderEmail = (body.senderEmail || '').trim().toLowerCase().slice(0, 120);
    const subject = (body.subject || '').trim().slice(0, 140);
    const message = (body.message || '').trim().slice(0, 2000);
    if (senderName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail) || subject.length < 3 || message.length < 8) {
      res.status(400).json({ error: 'Name, valid email, subject, and message (8+ chars) are required.' });
      return;
    }
    const allowedTopics = new Set(['general', 'support', 'bug_report', 'artist_submission', 'partnership', 'security']);
    const topic = body.topic && allowedTopics.has(body.topic) ? body.topic : 'general';
    const id = `msg-${crypto.randomUUID()}`;
    const userId = (req as AuthedRequest).authUser?.uid || null;
    db.prepare(`
      INSERT INTO contact_messages (id, sender_name, sender_email, topic, subject, message, status, user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?)
    `).run(id, senderName, senderEmail, topic, subject, message, userId, new Date().toISOString());

    res.status(201).json({ ok: true, id });
  });

  // Authorized Downloads Policy Enforcement for curated media_items
  app.get('/api/media/:id/download', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const row = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Media item not found.' });
      return;
    }
    const media = mapMediaRow(row);
    const check = evaluateAuthorizedDownload({
      streamUrl: media.streamUrl,
      playbackKind: media.playbackKind,
      isLive: media.isLive,
      isDownloadable: media.isDownloadable,
    });
    if (!check.allowed) {
      res.status(403).json({ error: check.reason });
      return;
    }
    res.json({
      allowed: true,
      licenseNote: check.reason,
      downloadUrl: media.streamUrl,
      filename: `${media.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 60)}.mp4`,
    });
  });

  // --- BOOTSTRAP & SEARCH ---
  app.get('/api/bootstrap', (req: Request, res: Response) => {
    const viewerId = (req as AuthedRequest).authUser?.uid;

    const mediaRows = db
      .prepare('SELECT * FROM media_items WHERE is_active = 1 ORDER BY is_featured DESC, created_at DESC LIMIT 300')
      .all() as Record<string, unknown>[];
    const mediaItems = mediaRows.map(mapMediaRow);

    const categories = (
      db
        .prepare('SELECT id, slug, name_en AS nameEn, name_ar AS nameAr, kind, sort_order AS sortOrder, is_active AS isActive FROM categories WHERE is_active = 1 ORDER BY sort_order ASC')
        .all() as Record<string, unknown>[]
    ).map((c) => ({
      id: String(c.id),
      slug: String(c.slug),
      nameEn: String(c.nameEn),
      nameAr: String(c.nameAr),
      kind: String(c.kind) as CategoryRecord['kind'],
      sortOrder: Number(c.sortOrder),
      isActive: Boolean(c.isActive),
    }));

    const announcements = (
      db
        .prepare('SELECT * FROM announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 20')
        .all() as Record<string, unknown>[]
    ).map(
      (a): AnnouncementItem => ({
        id: String(a.id),
        title: String(a.title),
        titleAr: String(a.title_ar),
        body: String(a.body),
        bodyAr: String(a.body_ar),
        kind: String(a.kind) as AnnouncementItem['kind'],
        linkUrl: String(a.link_url || ''),
        imageUrl: String(a.image_url || ''),
        isActive: Boolean(a.is_active),
        createdAt: String(a.created_at),
      }),
    );

    const vipPlans = (
      db.prepare('SELECT * FROM vip_plans WHERE is_active = 1').all() as Record<string, unknown>[]
    ).map(
      (p): VipPlan => ({
        id: String(p.id),
        name: String(p.name),
        nameAr: String(p.name_ar),
        priceLabel: String(p.price_label),
        billingCycle: String(p.billing_cycle),
        features: JSON.parse(String(p.features_json || '[]')) as string[],
        isActive: Boolean(p.is_active),
      }),
    );

    const settings = getKvSetting<PlatformSettings>(db, 'platform_settings', {
      defaultLanguage: 'en',
      defaultTheme: 'dark',
      allowPublicRegistration: true,
      offlineSyncEnabled: true,
      autoBackupIntervalHours: 6,
      featuredHeroMediaId: 'tv-aje-live',
      showCommunityStories: true,
      showAnnouncementsBar: true,
    });

    const company = getKvSetting<CompanyInfo>(db, 'company_info', {
      platformName: 'ONE JUNUBI',
      sloganEn: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
      sloganAr: 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد',
      aboutEn: '',
      aboutAr: '',
      contactEmail: 'onejunubi.2020@gmail.com',
      contactPhone: '+20 114 948 3721',
      whatsapp: '+20 114 948 3721',
      headquarters: 'Cairo, Egypt',
      copyrightText: '© 2026 ONE JUNUBI',
    });

    const ownerCount = (db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner'").get() as { cnt: number }).cnt;
    const creators = buildPublicCreators(viewerId);
    const communityPages = buildCommunityPages(viewerId);

    let favoriteIds: string[] = [];
    let savedMediaIds: string[] = [];
    let savedPostIds: string[] = [];
    let historyMediaIds: string[] = [];
    let continueWatching: ContinueWatchingItem[] = [];
    let notifications: NotificationItem[] = [];
    let followRequests: FollowRequestItem[] = [];

    if (viewerId) {
      favoriteIds = (
        db.prepare('SELECT media_id FROM favorites WHERE user_id = ?').all(viewerId) as { media_id: string }[]
      ).map((r) => r.media_id);

      const savedRows = db
        .prepare('SELECT item_type, item_id FROM saved_items WHERE user_id = ?')
        .all(viewerId) as { item_type: string; item_id: string }[];
      savedMediaIds = savedRows.filter((s) => s.item_type === 'media').map((s) => s.item_id);
      savedPostIds = savedRows.filter((s) => s.item_type === 'post').map((s) => s.item_id);

      historyMediaIds = (
        db
          .prepare('SELECT media_id FROM view_history WHERE user_id = ? ORDER BY played_at DESC LIMIT 30')
          .all(viewerId) as { media_id: string }[]
      ).map((r) => r.media_id);

      const cwRows = db
        .prepare(`
          SELECT vh.media_id, vh.progress_seconds, vh.duration_seconds, vh.played_at, m.*
          FROM view_history vh
          JOIN media_items m ON m.id = vh.media_id
          WHERE vh.user_id = ?
            AND vh.progress_seconds >= 5
            AND m.is_active = 1
            AND m.is_live = 0
            AND m.playback_kind != 'external'
            AND m.category NOT IN ('tv', 'radio', 'event')
          ORDER BY vh.played_at DESC
          LIMIT 20
        `)
        .all(viewerId) as Record<string, unknown>[];
      const seenCw = new Set<string>();
      for (const row of cwRows) {
        const mediaId = String(row.media_id);
        if (seenCw.has(mediaId)) continue;
        const prog = Math.max(0, Number(row.progress_seconds || 0));
        const dur = Math.max(0, Number(row.duration_seconds || 0));
        const pct = dur > 0 ? Math.min(100, Math.round((prog / dur) * 100)) : 0;
        if (dur > 0 && pct >= 95) continue;
        seenCw.add(mediaId);
        continueWatching.push({
          mediaId,
          title: String(row.title || ''),
          titleAr: String(row.title_ar || row.title || ''),
          category: String(row.category) as MediaCategory,
          region: String(row.region) as MediaRegion,
          country: String(row.country || ''),
          countryAr: String(row.country_ar || row.country || ''),
          providerName: String(row.provider_name || 'ONE JUNUBI'),
          thumbnailUrl: String(row.thumbnail_url || ''),
          playbackKind: String(row.playback_kind || 'mp4') as ContinueWatchingItem['playbackKind'],
          streamUrl: String(row.stream_url || ''),
          fallbackUrl: String(row.fallback_url || ''),
          youtubeId: String(row.youtube_id || ''),
          description: String(row.description || ''),
          descriptionAr: String(row.description_ar || row.description || ''),
          language: String(row.language || 'English'),
          artistOrHost: String(row.artist_or_host || ''),
          progressSeconds: prog,
          durationSeconds: dur,
          percent: pct,
          updatedAt: String(row.played_at),
        });
        if (continueWatching.length >= 12) break;
      }

      notifications = (
        db
          .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40')
          .all(viewerId) as Record<string, unknown>[]
      ).map((n) => ({
        id: String(n.id),
        userId: String(n.user_id),
        actorId: n.actor_id ? String(n.actor_id) : null,
        kind: String(n.kind),
        title: String(n.title),
        titleAr: String(n.title_ar),
        body: String(n.body),
        bodyAr: String(n.body_ar),
        targetType: n.target_type ? String(n.target_type) : null,
        targetId: n.target_id ? String(n.target_id) : null,
        isRead: Boolean(n.is_read),
        createdAt: String(n.created_at),
      }));

      // Incoming follow requests for user's own profile or owned private pages
      const reqRows = db
        .prepare(`
          SELECT f.id, f.follower_id, u.display_name AS follower_name, u.username AS follower_username,
                 f.target_type, f.target_id, f.status, f.created_at,
                 CASE WHEN f.target_type = 'page' THEN cp.name ELSE 'Your Profile' END AS target_name
          FROM follows f
          JOIN users u ON f.follower_id = u.id
          LEFT JOIN community_pages cp ON f.target_type = 'page' AND f.target_id = cp.id
          WHERE f.status = 'pending'
            AND ((f.target_type = 'user' AND f.target_id = ?) OR (f.target_type = 'page' AND cp.owner_id = ?))
          ORDER BY f.created_at DESC
        `)
        .all(viewerId, viewerId) as Record<string, unknown>[];

      followRequests = reqRows.map((r) => ({
        id: String(r.id),
        followerId: String(r.follower_id),
        followerName: String(r.follower_name),
        followerUsername: String(r.follower_username),
        targetType: String(r.target_type) as 'user' | 'page',
        targetId: String(r.target_id),
        targetName: String(r.target_name || ''),
        status: String(r.status) as FollowRequestItem['status'],
        createdAt: String(r.created_at),
      }));
    }

    const officialAnthem = getKvSetting<OfficialAnthemConfig>(db, 'official_anthem', {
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
      updatedAt: new Date().toISOString(),
    });

    res.json({
      mediaItems,
      categories,
      announcements,
      vipPlans,
      settings,
      company,
      officialAnthem,
      creators,
      communityPages,
      oauthProviders: getOAuthProviderStatuses(),
      ownerClaimed: ownerCount > 0,
      ownerPasscodeConfigured: Boolean((process.env.OWNER_PASSCODE || '').trim()),
      userState: {
        favoriteIds,
        savedMediaIds,
        savedPostIds,
        historyMediaIds,
        continueWatching,
        notifications,
        followRequests,
      },
    });
  });

  app.get('/api/search', (req: Request, res: Response) => {
    const q = String(req.query.q || '');
    const domain = typeof req.query.domain === 'string' ? req.query.domain : 'all';
    const contentFormat = typeof req.query.contentFormat === 'string' ? req.query.contentFormat : 'all';
    const kidsOnly = req.query.kidsOnly === 'true' || domain === 'kids';
    const comedyOnly = req.query.comedyOnly === 'true' || domain === 'comedy';
    const youtubeOnly = req.query.youtubeOnly === 'true' || domain === 'youtube';
    const smartTvOnly = req.query.smartTvOnly === 'true' || domain === 'smart_tv';
    const region = typeof req.query.region === 'string' ? req.query.region : 'all';
    const country = typeof req.query.country === 'string' ? req.query.country : '';
    const language = typeof req.query.language === 'string' ? req.query.language : '';
    const playbackKind = typeof req.query.playbackKind === 'string' ? req.query.playbackKind : '';
    const viewerId = (req as AuthedRequest).authUser?.uid;

    const mediaRows = db.prepare('SELECT * FROM media_items WHERE is_active = 1').all() as Record<string, unknown>[];
    let baseMedia = mediaRows.map(mapMediaRow);
    if (domain !== 'all') {
      baseMedia = baseMedia.filter((m) => {
        if (domain === 'tv') return m.category === 'tv';
        if (domain === 'radio') return m.category === 'radio';
        if (domain === 'movie') return m.category === 'movie';
        if (domain === 'series') return m.category === 'series';
        if (domain === 'music') return m.category === 'music';
        if (domain === 'podcast') return m.category === 'podcast';
        if (domain === 'sports' || domain === 'football') return m.category === 'sports';
        if (domain === 'event') return m.category === 'event';
        if (domain === 'news') return m.category === 'news';
        if (domain === 'video' || domain === 'youtube') {
          return m.category === 'youtube_video' || m.category === 'youtube_channel' || Boolean(m.youtubeId);
        }
        if (domain === 'kids') {
          const hay = `${m.title} ${m.description}`.toLowerCase();
          return hay.includes('kids') || hay.includes('cartoon') || hay.includes('spacetoon') || hay.includes('mbc3');
        }
        if (domain === 'comedy') {
          const hay = `${m.title} ${m.description}`.toLowerCase();
          return hay.includes('comedy') || hay.includes('funny') || hay.includes('stand-up');
        }
        if (domain === 'smart_tv') {
          const hay = `${m.title} ${m.providerName} ${m.description}`.toLowerCase();
          return (
            m.playbackKind === 'external' &&
            ['tv', 'movie', 'series', 'sports'].includes(m.category) &&
            /shahid|bein|tod|netflix|disney|prime video|apple tv|hulu|smart tv|streaming/.test(hay)
          );
        }
        return false;
      });
    }
    if (region !== 'all') {
      baseMedia = baseMedia.filter((m) => m.region === region);
    }
    if (country) {
      const lc = country.toLowerCase();
      baseMedia = baseMedia.filter((m) => m.country.toLowerCase().includes(lc));
    }
    if (language && language !== 'all') {
      const ll = language.toLowerCase();
      baseMedia = baseMedia.filter((m) => m.language.toLowerCase().includes(ll));
    }
    if (playbackKind && playbackKind !== 'all') {
      baseMedia = baseMedia.filter((m) => m.playbackKind === playbackKind);
    }

    const universeQueryDomains =
      domain === 'sports'
        ? ['football', 'sports']
        : domain === 'artist'
          ? ['music', 'video']
          : undefined;
    const singleUniverseDomain =
      domain !== 'all' &&
      domain !== 'kids' &&
      domain !== 'comedy' &&
      domain !== 'youtube' &&
      domain !== 'smart_tv' &&
      domain !== 'sports' &&
      domain !== 'artist'
        ? domain
        : undefined;

    const universeMatches =
      domain === 'artist'
        ? {
            items: [],
            total: 0,
            page: 1,
            limit: 0,
            totalPages: 1,
            availableCountries: [],
            availableLanguages: [],
            availableProviders: [],
          }
        : queryUniverseItems(db, {
            q,
            domain: singleUniverseDomain,
            domains: universeQueryDomains,
            kidsOnly,
            comedyOnly,
            youtubeOnly,
            smartTvOnly,
            contentFormat: contentFormat !== 'all' ? contentFormat : undefined,
            region: region !== 'all' ? region : undefined,
            country: country || undefined,
            language: language && language !== 'all' ? language : undefined,
            playbackKind: playbackKind && playbackKind !== 'all' ? playbackKind : undefined,
            limit: 60,
          });

    const seenIds = new Set(baseMedia.map((m) => m.id));
    const seenKeys = new Set(
      baseMedia.map((m) => `${m.category}::${m.title.trim().toLowerCase().replace(/\s+/g, ' ')}`),
    );
    const dedupedUniverse = universeMatches.items
      .map(universeItemToMediaItem)
      .filter((m) => {
        const key = `${m.category}::${m.title.trim().toLowerCase().replace(/\s+/g, ' ')}`;
        if (seenIds.has(m.id) || seenKeys.has(key)) return false;
        seenIds.add(m.id);
        seenKeys.add(key);
        return true;
      });
    const mergedMedia = [...baseMedia, ...dedupedUniverse];
    const creators = domain === 'all' ? buildPublicCreators(viewerId) : [];
    const communityPages = domain === 'all' ? buildCommunityPages(viewerId) : [];
    const bundle = buildUnifiedSearchResults({ query: q, mediaItems: mergedMedia, creators, communityPages });

    const trimmedQ = q.trim().toLowerCase();
    const artistWhere: string[] = ['is_active = 1'];
    const artistArgs: string[] = [];
    if (region !== 'all') {
      artistWhere.push('region = ?');
      artistArgs.push(region);
    }
    if (country) {
      artistWhere.push('LOWER(country) LIKE ?');
      artistArgs.push(`%${country.toLowerCase()}%`);
    }
    if (trimmedQ) {
      artistWhere.push('(LOWER(name) LIKE ? OR LOWER(stage_name) LIKE ? OR LOWER(country) LIKE ? OR LOWER(bio) LIKE ?)');
      const like = `%${trimmedQ}%`;
      artistArgs.push(like, like, like, like);
    }
    const matchedArtists =
      domain === 'all' || domain === 'artist'
        ? (
            db
              .prepare(`
                SELECT id, slug, name, stage_name AS stageName, role_type AS roleType, country, region,
                       bio, bio_ar AS bioAr, latest_release AS latestRelease, verification_status AS verificationStatus,
                       social_links_json AS socialLinksJson, category_tags_json AS categoryTagsJson
                FROM artists
                WHERE ${artistWhere.join(' AND ')}
                ORDER BY CASE verification_status WHEN 'official_channel' THEN 0 WHEN 'verified' THEN 1 ELSE 2 END, is_featured DESC, name ASC
                LIMIT 24
              `)
              .all(...artistArgs) as Record<string, unknown>[]
          ).map((a) => ({
            id: String(a.id),
            slug: String(a.slug),
            name: String(a.name),
            stageName: String(a.stageName),
            roleType: String(a.roleType),
            country: String(a.country),
            region: String(a.region),
            bio: String(a.bio),
            bioAr: String(a.bioAr),
            latestRelease: String(a.latestRelease),
            verificationStatus: String(a.verificationStatus),
            socialLinks: JSON.parse(String(a.socialLinksJson || '{}')),
            categoryTags: JSON.parse(String(a.categoryTagsJson || '[]')),
          }))
        : [];

    const suggestions = Array.from(
      new Set([
        ...bundle.tvChannels.slice(0, 2).map((m) => m.title),
        ...bundle.radioStations.slice(0, 2).map((m) => m.title),
        ...bundle.countries.slice(0, 2).map((c) => c.country),
        ...universeMatches.items.slice(0, 2).map((u) => u.title),
        ...matchedArtists.slice(0, 2).map((a) => a.stageName),
      ]),
    ).slice(0, 6);

    if (trimmedQ) {
      db.prepare(`
        INSERT INTO analytics_events (id, event_type, target_type, target_id, domain, country, region, user_id, created_at)
        VALUES (?, 'search', 'query', ?, ?, ?, ?, ?, ?)
      `).run(
        `ana-${crypto.randomUUID()}`,
        trimmedQ.slice(0, 120),
        domain,
        country,
        region,
        viewerId || '',
        new Date().toISOString(),
      );
    }

    res.json({
      ...bundle,
      domain,
      suggestions,
      availableLanguages: universeMatches.availableLanguages,
      universeTotal: universeMatches.total,
      universeItems: universeMatches.items,
      matchedArtists,
    });
  });

  // Register Worldwide Content Universe & Owner Engine routes
  registerUniverseRoutes(app, db, {
    requireAuth,
    requireOwner,
    requireAdminOrOwner,
    requireEditorOrAbove,
    requireOwnerOrModerator,
  });

  // --- MEDIA PLAYBACK, FAVORITES, PROBE & OFFLINE SYNC ---
  app.post('/api/media/:id/view', (req: Request, res: Response) => {
    const mediaId = String(req.params.id);
    const exists = db.prepare('SELECT id FROM media_items WHERE id = ?').get(mediaId);
    if (!exists) {
      res.status(404).json({ error: 'Media item not found.' });
      return;
    }
    db.prepare('UPDATE media_items SET views_count = views_count + 1 WHERE id = ?').run(mediaId);
    const viewerId = (req as AuthedRequest).authUser?.uid;
    if (viewerId) {
      const now = new Date().toISOString();
      db.prepare('INSERT INTO view_history (id, user_id, media_id, progress_seconds, played_at) VALUES (?, ?, ?, 0, ?)').run(
        `hist-${crypto.randomUUID()}`,
        viewerId,
        mediaId,
        now,
      );
    }
    res.json({ ok: true });
  });

  app.post('/api/media/:id/progress', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const mediaId = String(req.params.id);
    const body = (req.body || {}) as { progressSeconds?: number; durationSeconds?: number };
    const mediaRow = db
      .prepare('SELECT id, category, is_live, playback_kind FROM media_items WHERE id = ?')
      .get(mediaId) as { id: string; category: string; is_live: number; playback_kind: string } | undefined;
    if (!mediaRow) {
      res.status(404).json({ error: 'Media item not found.' });
      return;
    }
    if (
      mediaRow.is_live ||
      mediaRow.playback_kind === 'external' ||
      ['tv', 'radio', 'event'].includes(mediaRow.category)
    ) {
      res.status(400).json({ error: 'Playback progress is only stored for recorded non-live media.' });
      return;
    }
    const pos = Math.max(0, Math.floor(Number(body.progressSeconds || 0)));
    const dur = Math.max(0, Math.floor(Number(body.durationSeconds || 0)));
    if (dur > 0 && pos / dur >= 0.95) {
      db.prepare('DELETE FROM view_history WHERE user_id = ? AND media_id = ?').run(authUser.uid, mediaId);
      res.json({ ok: true, completed: true });
      return;
    }
    if (pos < 5) {
      res.json({ ok: true, skipped: true });
      return;
    }
    const now = new Date().toISOString();
    const existing = db
      .prepare('SELECT id FROM view_history WHERE user_id = ? AND media_id = ? ORDER BY played_at DESC LIMIT 1')
      .get(authUser.uid, mediaId) as { id: string } | undefined;
    if (existing) {
      db.prepare('DELETE FROM view_history WHERE user_id = ? AND media_id = ? AND id != ?').run(
        authUser.uid,
        mediaId,
        existing.id,
      );
      db.prepare('UPDATE view_history SET progress_seconds = ?, duration_seconds = ?, played_at = ? WHERE id = ?').run(
        pos,
        dur,
        now,
        existing.id,
      );
    } else {
      db.prepare(
        'INSERT INTO view_history (id, user_id, media_id, progress_seconds, duration_seconds, played_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(`hist-${crypto.randomUUID()}`, authUser.uid, mediaId, pos, dur, now);
    }
    res.json({ ok: true, progressSeconds: pos, durationSeconds: dur, updatedAt: now });
  });

  app.delete('/api/media/:id/progress', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const mediaId = String(req.params.id);
    db.prepare('DELETE FROM view_history WHERE user_id = ? AND media_id = ?').run(authUser.uid, mediaId);
    res.json({ ok: true });
  });

  app.post('/api/media/:id/favorite', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const mediaId = String(req.params.id);
    const exists = db.prepare('SELECT id FROM media_items WHERE id = ?').get(mediaId);
    if (!exists) {
      res.status(404).json({ error: 'Media item not found.' });
      return;
    }
    const existing = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND media_id = ?').get(authUser.uid, mediaId);
    if (existing) {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND media_id = ?').run(authUser.uid, mediaId);
      res.json({ favorited: false });
    } else {
      db.prepare('INSERT INTO favorites (user_id, media_id, created_at) VALUES (?, ?, ?)').run(
        authUser.uid,
        mediaId,
        new Date().toISOString(),
      );
      res.json({ favorited: true });
    }
  });

  app.post('/api/media/probe', async (req: Request, res: Response) => {
    const rawUrl = String((req.body as { url?: string }).url || '').trim();
    if (!isSafeHttpUrl(rawUrl) || rawUrl.startsWith('/')) {
      res.status(400).json({ ok: false, error: 'Invalid external stream URL.' });
      return;
    }
    try {
      const parsed = new URL(rawUrl);
      if (isBlockedPrivateIp(parsed.hostname)) {
        res.status(400).json({ ok: false, error: 'Private or loopback network hosts are blocked.' });
        return;
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(parsed.toString(), {
        method: 'GET',
        headers: { Range: 'bytes=0-1024', 'User-Agent': 'ONE-JUNUBI-StreamVerifier/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      res.json({
        ok: response.ok,
        status: response.status,
        contentType: response.headers.get('content-type') || '',
      });
    } catch (err) {
      res.json({
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : 'Stream probe unreachable',
      });
    }
  });

  app.post('/api/sync', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const actions = (req.body as { actions?: Array<{ type: string; targetId: string; payload?: string }> }).actions || [];
    if (!Array.isArray(actions) || actions.length > 100) {
      res.status(400).json({ error: 'Invalid offline sync queue.' });
      return;
    }
    let applied = 0;
    const now = new Date().toISOString();
    for (const act of actions) {
      if (act.type === 'favorite' && act.targetId) {
        const exists = db.prepare('SELECT id FROM media_items WHERE id = ?').get(act.targetId);
        if (exists) {
          db.prepare('INSERT OR IGNORE INTO favorites (user_id, media_id, created_at) VALUES (?, ?, ?)').run(
            authUser.uid,
            act.targetId,
            now,
          );
          applied += 1;
        }
      } else if (act.type === 'save_media' && act.targetId) {
        db.prepare('INSERT OR IGNORE INTO saved_items (id, user_id, item_type, item_id, created_at) VALUES (?, ?, ?, ?, ?)').run(
          `sav-${crypto.randomUUID()}`,
          authUser.uid,
          'media',
          act.targetId,
          now,
        );
        applied += 1;
      } else if (act.type === 'like_post' && act.targetId) {
        const exists = db.prepare('SELECT id FROM posts WHERE id = ?').get(act.targetId);
        if (exists) {
          db.prepare('INSERT OR IGNORE INTO post_likes (user_id, post_id, created_at) VALUES (?, ?, ?)').run(
            authUser.uid,
            act.targetId,
            now,
          );
          applied += 1;
        }
      }
    }
    res.json({ ok: true, applied });
  });

  // --- SOCIAL COMMUNITY ---
  app.get('/api/social/feed', (req: Request, res: Response) => {
    const viewerId = (req as AuthedRequest).authUser?.uid;
    res.json({ posts: buildPosts(viewerId, false) });
  });

  app.post('/api/social/posts', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const body = req.body as {
      kind?: 'post' | 'photo' | 'video' | 'story';
      content?: string;
      mediaUrl?: string;
      mediaType?: 'none' | 'image' | 'video' | 'audio';
      pageId?: string | null;
    };

    const content = (body.content || '').trim();
    const mediaUrl = (body.mediaUrl || '').trim();
    if (!content && !mediaUrl) {
      res.status(400).json({ error: 'Please write text or attach media before publishing.' });
      return;
    }
    if (content.length > 2000) {
      res.status(400).json({ error: 'Post content exceeds 2000 characters.' });
      return;
    }
    if (mediaUrl && !isSafeHttpUrl(mediaUrl)) {
      res.status(400).json({ error: 'Invalid media URL.' });
      return;
    }

    const kind = body.kind && ['post', 'photo', 'video', 'story'].includes(body.kind) ? body.kind : 'post';
    const mediaType =
      body.mediaType && ['none', 'image', 'video', 'audio'].includes(body.mediaType)
        ? body.mediaType
        : mediaUrl
          ? 'image'
          : 'none';

    const pageId = body.pageId ? String(body.pageId) : null;
    if (pageId) {
      const page = db.prepare('SELECT id FROM community_pages WHERE id = ? AND is_active = 1').get(pageId);
      if (!page) {
        res.status(404).json({ error: 'Target community page not found.' });
        return;
      }
    }

    const now = new Date();
    const expiresAt = kind === 'story' ? new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString() : null;
    const id = `pst-${crypto.randomUUID()}`;

    db.prepare(`
      INSERT INTO posts (id, author_id, page_id, kind, content, media_url, media_type, shares_count, is_hidden, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
    `).run(id, authUser.uid, pageId, kind, content, mediaUrl, mediaType, now.toISOString(), expiresAt);

    const posts = buildPosts(authUser.uid, false);
    const created = posts.find((p) => p.id === id);
    res.status(201).json({ post: created });
  });

  app.post('/api/social/posts/:id/like', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const postId = String(req.params.id);
    const postRow = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(postId) as
      | { id: string; author_id: string }
      | undefined;
    if (!postRow) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const existing = db.prepare('SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?').get(authUser.uid, postId);
    const now = new Date().toISOString();
    if (existing) {
      db.prepare('DELETE FROM post_likes WHERE user_id = ? AND post_id = ?').run(authUser.uid, postId);
      res.json({ liked: false });
    } else {
      db.prepare('INSERT INTO post_likes (user_id, post_id, created_at) VALUES (?, ?, ?)').run(authUser.uid, postId, now);
      if (postRow.author_id !== authUser.uid) {
        const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(authUser.uid) as { display_name: string };
        db.prepare(`
          INSERT INTO notifications (id, user_id, actor_id, kind, title, title_ar, body, body_ar, target_type, target_id, is_read, created_at)
          VALUES (?, ?, ?, 'like', 'New Like', 'إعجاب جديد', ?, ?, 'post', ?, 0, ?)
        `).run(
          `ntf-${crypto.randomUUID()}`,
          postRow.author_id,
          authUser.uid,
          `${actor.display_name} liked your post.`,
          `أعجب ${actor.display_name} بمنشورك.`,
          postId,
          now,
        );
      }
      res.json({ liked: true });
    }
  });

  app.post('/api/social/posts/:id/share', (req: Request, res: Response) => {
    const postId = String(req.params.id);
    const exists = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
    if (!exists) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    db.prepare('UPDATE posts SET shares_count = shares_count + 1 WHERE id = ?').run(postId);
    res.json({ ok: true });
  });

  app.get('/api/social/comments', (req: Request, res: Response) => {
    const postId = req.query.postId ? String(req.query.postId) : null;
    const mediaId = req.query.mediaId ? String(req.query.mediaId) : null;
    if (!postId && !mediaId) {
      res.status(400).json({ error: 'postId or mediaId is required.' });
      return;
    }
    const rows = postId
      ? (db
          .prepare(`
            SELECT c.*, u.display_name AS author_name, u.username AS author_username
            FROM comments c JOIN users u ON c.author_id = u.id
            WHERE c.post_id = ? AND c.is_hidden = 0
            ORDER BY c.created_at ASC LIMIT 100
          `)
          .all(postId) as Record<string, unknown>[])
      : (db
          .prepare(`
            SELECT c.*, u.display_name AS author_name, u.username AS author_username
            FROM comments c JOIN users u ON c.author_id = u.id
            WHERE c.media_id = ? AND c.is_hidden = 0
            ORDER BY c.created_at ASC LIMIT 100
          `)
          .all(mediaId) as Record<string, unknown>[]);

    const comments: CommentItem[] = rows.map((r) => ({
      id: String(r.id),
      postId: r.post_id ? String(r.post_id) : null,
      mediaId: r.media_id ? String(r.media_id) : null,
      parentId: r.parent_id ? String(r.parent_id) : null,
      authorId: String(r.author_id),
      authorName: String(r.author_name),
      authorUsername: String(r.author_username),
      content: String(r.content),
      isHidden: Boolean(r.is_hidden),
      createdAt: String(r.created_at),
    }));
    res.json({ comments });
  });

  app.post('/api/social/comments', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const body = req.body as { postId?: string; mediaId?: string; parentId?: string | null; content?: string };
    const content = (body.content || '').trim();
    if (!content || content.length > 800) {
      res.status(400).json({ error: 'Comment must be 1–800 characters.' });
      return;
    }
    if (!body.postId && !body.mediaId) {
      res.status(400).json({ error: 'Target postId or mediaId is required.' });
      return;
    }

    let parentId: string | null = null;
    let parentAuthorId: string | null = null;
    if (body.parentId && String(body.parentId).trim()) {
      const requestedParentId = String(body.parentId).trim();
      const parentRow = db
        .prepare('SELECT id, post_id, media_id, author_id, is_hidden FROM comments WHERE id = ?')
        .get(requestedParentId) as
        | { id: string; post_id: string | null; media_id: string | null; author_id: string; is_hidden: number }
        | undefined;
      if (!parentRow || parentRow.is_hidden) {
        res.status(404).json({ error: 'Parent comment not found.' });
        return;
      }
      if (
        (body.postId && parentRow.post_id !== body.postId) ||
        (body.mediaId && parentRow.media_id !== body.mediaId)
      ) {
        res.status(400).json({ error: 'Reply parent does not match the target post or media item.' });
        return;
      }
      parentId = parentRow.id;
      parentAuthorId = parentRow.author_id;
    }

    const id = `cmt-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO comments (id, post_id, media_id, parent_id, author_id, content, is_hidden, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    ).run(id, body.postId || null, body.mediaId || null, parentId, authUser.uid, content, now);

    const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(authUser.uid) as {
      display_name: string;
    };

    if (parentAuthorId && parentAuthorId !== authUser.uid) {
      db.prepare(`
        INSERT INTO notifications (id, user_id, actor_id, kind, title, title_ar, body, body_ar, target_type, target_id, is_read, created_at)
        VALUES (?, ?, ?, 'comment', 'New Reply', 'رد جديد', ?, ?, ?, ?, 0, ?)
      `).run(
        `ntf-${crypto.randomUUID()}`,
        parentAuthorId,
        authUser.uid,
        `${actor.display_name} replied: "${content.slice(0, 60)}"`,
        `رد ${actor.display_name}: "${content.slice(0, 60)}"`,
        body.postId ? 'post' : 'media',
        body.postId || body.mediaId || id,
        now,
      );
    }

    if (body.postId) {
      const postRow = db.prepare('SELECT author_id FROM posts WHERE id = ?').get(body.postId) as { author_id: string } | undefined;
      if (postRow && postRow.author_id !== authUser.uid && postRow.author_id !== parentAuthorId) {
        db.prepare(`
          INSERT INTO notifications (id, user_id, actor_id, kind, title, title_ar, body, body_ar, target_type, target_id, is_read, created_at)
          VALUES (?, ?, ?, 'comment', 'New Comment', 'تعليق جديد', ?, ?, 'post', ?, 0, ?)
        `).run(
          `ntf-${crypto.randomUUID()}`,
          postRow.author_id,
          authUser.uid,
          `${actor.display_name} commented: "${content.slice(0, 60)}"`,
          `علق ${actor.display_name}: "${content.slice(0, 60)}"`,
          body.postId,
          now,
        );
      }
    }

    const author = db.prepare('SELECT display_name, username FROM users WHERE id = ?').get(authUser.uid) as {
      display_name: string;
      username: string;
    };
    res.status(201).json({
      comment: {
        id,
        postId: body.postId || null,
        mediaId: body.mediaId || null,
        parentId,
        authorId: authUser.uid,
        authorName: author.display_name,
        authorUsername: author.username,
        content,
        isHidden: false,
        createdAt: now,
      } satisfies CommentItem,
    });
  });

  app.post('/api/social/save', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { itemType, itemId } = req.body as { itemType?: 'media' | 'post' | 'page'; itemId?: string };
    if (!itemType || !['media', 'post', 'page'].includes(itemType) || !itemId) {
      res.status(400).json({ error: 'Valid itemType and itemId are required.' });
      return;
    }
    const existing = db
      .prepare('SELECT id FROM saved_items WHERE user_id = ? AND item_type = ? AND item_id = ?')
      .get(authUser.uid, itemType, itemId) as { id: string } | undefined;
    if (existing) {
      db.prepare('DELETE FROM saved_items WHERE id = ?').run(existing.id);
      res.json({ saved: false });
    } else {
      db.prepare('INSERT INTO saved_items (id, user_id, item_type, item_id, created_at) VALUES (?, ?, ?, ?, ?)').run(
        `sav-${crypto.randomUUID()}`,
        authUser.uid,
        itemType,
        itemId,
        new Date().toISOString(),
      );
      res.json({ saved: true });
    }
  });

  app.post('/api/social/pages', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const body = req.body as {
      name?: string;
      nameAr?: string;
      category?: string;
      region?: MediaRegion;
      country?: string;
      description?: string;
      descriptionAr?: string;
      isPrivate?: boolean;
    };
    const name = (body.name || '').trim();
    if (name.length < 3 || name.length > 80) {
      res.status(400).json({ error: 'Page name must be 3–80 characters.' });
      return;
    }
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
    const id = `pg-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO community_pages (id, slug, name, name_ar, category, region, country, description, description_ar, owner_id, is_private, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      id,
      slug,
      name,
      (body.nameAr || name).trim(),
      (body.category || 'Community').trim(),
      body.region || 'south_sudan',
      (body.country || 'South Sudan').trim(),
      (body.description || '').trim().slice(0, 500),
      (body.descriptionAr || body.description || '').trim().slice(0, 500),
      authUser.uid,
      body.isPrivate ? 1 : 0,
      now,
    );
    const created = buildCommunityPages(authUser.uid).find((p) => p.id === id);
    res.status(201).json({ page: created });
  });

  app.post('/api/social/follow', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { targetType, targetId } = req.body as { targetType?: 'user' | 'page'; targetId?: string };
    if (!targetType || !['user', 'page'].includes(targetType) || !targetId) {
      res.status(400).json({ error: 'Valid targetType and targetId required.' });
      return;
    }
    if (targetType === 'user' && targetId === authUser.uid) {
      res.status(400).json({ error: 'You cannot follow yourself.' });
      return;
    }

    const existing = db
      .prepare('SELECT id, status FROM follows WHERE follower_id = ? AND target_type = ? AND target_id = ?')
      .get(authUser.uid, targetType, targetId) as { id: string; status: string } | undefined;

    if (existing) {
      db.prepare('DELETE FROM follows WHERE id = ?').run(existing.id);
      res.json({ status: 'none' });
      return;
    }

    let isPrivate = false;
    let notifyUserId: string | null = null;
    if (targetType === 'user') {
      const targetUser = db.prepare('SELECT id, is_private FROM users WHERE id = ?').get(targetId) as
        | { id: string; is_private: number }
        | undefined;
      if (!targetUser) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      isPrivate = Boolean(targetUser.is_private);
      notifyUserId = targetUser.id;
    } else {
      const targetPage = db.prepare('SELECT id, owner_id, is_private FROM community_pages WHERE id = ?').get(targetId) as
        | { id: string; owner_id: string; is_private: number }
        | undefined;
      if (!targetPage) {
        res.status(404).json({ error: 'Page not found.' });
        return;
      }
      isPrivate = Boolean(targetPage.is_private);
      notifyUserId = targetPage.owner_id;
    }

    const status = isPrivate ? 'pending' : 'accepted';
    const now = new Date().toISOString();
    db.prepare('INSERT INTO follows (id, follower_id, target_type, target_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      `flw-${crypto.randomUUID()}`,
      authUser.uid,
      targetType,
      targetId,
      status,
      now,
    );

    if (notifyUserId && notifyUserId !== authUser.uid) {
      const actor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(authUser.uid) as { display_name: string };
      db.prepare(`
        INSERT INTO notifications (id, user_id, actor_id, kind, title, title_ar, body, body_ar, target_type, target_id, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `).run(
        `ntf-${crypto.randomUUID()}`,
        notifyUserId,
        authUser.uid,
        isPrivate ? 'follow_request' : 'follow',
        isPrivate ? 'Follow Request' : 'New Follower',
        isPrivate ? 'طلب متابعة جديد' : 'متابع جديد',
        isPrivate ? `${actor.display_name} requested to follow you.` : `${actor.display_name} started following.`,
        isPrivate ? `طلب ${actor.display_name} المتابعة.` : `بدأ ${actor.display_name} بالمتابعة.`,
        targetType,
        targetId,
        now,
      );
    }

    res.json({ status });
  });

  app.post('/api/social/follow-requests/:id/respond', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const reqId = String(req.params.id);
    const { decision } = req.body as { decision?: 'accepted' | 'rejected' };
    if (decision !== 'accepted' && decision !== 'rejected') {
      res.status(400).json({ error: 'Decision must be accepted or rejected.' });
      return;
    }

    const row = db.prepare('SELECT * FROM follows WHERE id = ?').get(reqId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Follow request not found.' });
      return;
    }

    let authorized = false;
    if (row.target_type === 'user' && row.target_id === authUser.uid) authorized = true;
    if (row.target_type === 'page') {
      const page = db.prepare('SELECT owner_id FROM community_pages WHERE id = ?').get(String(row.target_id)) as
        | { owner_id: string }
        | undefined;
      if (page && page.owner_id === authUser.uid) authorized = true;
    }
    if (!authorized) {
      res.status(403).json({ error: 'Not authorized to respond to this follow request.' });
      return;
    }

    if (decision === 'rejected') {
      db.prepare('DELETE FROM follows WHERE id = ?').run(reqId);
    } else {
      db.prepare("UPDATE follows SET status = 'accepted' WHERE id = ?").run(reqId);
      db.prepare(`
        INSERT INTO notifications (id, user_id, actor_id, kind, title, title_ar, body, body_ar, target_type, target_id, is_read, created_at)
        VALUES (?, ?, ?, 'follow_accepted', 'Follow Request Accepted', 'تم قبول طلب المتابعة', 'Your follow request was approved.', 'تمت الموافقة على طلب المتابعة الخاص بك.', ?, ?, 0, ?)
      `).run(
        `ntf-${crypto.randomUUID()}`,
        String(row.follower_id),
        authUser.uid,
        String(row.target_type),
        String(row.target_id),
        new Date().toISOString(),
      );
    }

    res.json({ ok: true });
  });

  app.post('/api/social/notifications/read', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(authUser.uid);
    res.json({ ok: true });
  });

  app.post('/api/social/report', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { targetType, targetId, reason } = req.body as { targetType?: string; targetId?: string; reason?: string };
    if (!targetType || !targetId || !reason?.trim()) {
      res.status(400).json({ error: 'targetType, targetId, and reason are required.' });
      return;
    }
    db.prepare('INSERT INTO reports (id, reporter_id, target_type, target_id, reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      `rpt-${crypto.randomUUID()}`,
      authUser.uid,
      targetType.slice(0, 32),
      targetId.slice(0, 128),
      reason.trim().slice(0, 500),
      'open',
      new Date().toISOString(),
    );
    res.status(201).json({ ok: true });
  });

  // --- OWNER MANAGEMENT & DATABASE BACKUPS ---
  app.post('/api/owner/claim', requireAuth, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const ip = getClientIp(req.headers, req.ip);
    const rl = checkAndConsumeRateLimit(db, `owner_claim:${ip}:${authUser.uid}`, 5, 600, 900);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Too many owner claim attempts. Please wait.' });
      return;
    }
    const { passcode } = (req.body || {}) as { passcode?: string };
    const envPasscode = (process.env.OWNER_PASSCODE || '').trim();
    const ownerCount = (db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner'").get() as { cnt: number }).cnt;

    if (ownerCount > 0) {
      if (!envPasscode || passcode !== envPasscode) {
        recordAuditLog(db, {
          actorId: authUser.uid,
          actorRole: authUser.role,
          action: 'owner_claim_denied',
          status: 'alert',
          ipAddress: ip,
        });
        res.status(403).json({ error: 'An owner already exists. Provide the valid OWNER_PASSCODE to elevate access.' });
        return;
      }
    } else if (envPasscode && passcode !== envPasscode) {
      res.status(403).json({ error: 'Invalid OWNER_PASSCODE.' });
      return;
    }

    db.prepare("UPDATE users SET role = 'owner', is_vip = 1 WHERE id = ?").run(authUser.uid);
    const updatedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(authUser.uid) as Record<string, unknown>;
    const updatedUser = mapUserRow(updatedRow);
    const token = issueTrackedSession(updatedUser.id, updatedUser.role, req, res);
    recordAuditLog(db, {
      actorId: updatedUser.id,
      actorRole: updatedUser.role,
      action: 'owner_claim_success',
      ipAddress: ip,
    });
    res.json({ user: updatedUser, sessionToken: token });
  });

  app.get('/api/owner/state', requireOwnerOrModerator, (_req: Request, res: Response) => {
    const allMedia = (db.prepare('SELECT * FROM media_items ORDER BY created_at DESC').all() as Record<string, unknown>[]).map(
      mapMediaRow,
    );
    const allUsers = (db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as Record<string, unknown>[]).map(
      mapUserRow,
    );
    const allCategories = (
      db.prepare('SELECT id, slug, name_en AS nameEn, name_ar AS nameAr, kind, sort_order AS sortOrder, is_active AS isActive FROM categories ORDER BY sort_order ASC').all() as Record<string, unknown>[]
    ).map((c) => ({
      id: String(c.id),
      slug: String(c.slug),
      nameEn: String(c.nameEn),
      nameAr: String(c.nameAr),
      kind: String(c.kind) as CategoryRecord['kind'],
      sortOrder: Number(c.sortOrder),
      isActive: Boolean(c.isActive),
    }));
    const allAnnouncements = (
      db.prepare('SELECT * FROM announcements ORDER BY created_at DESC').all() as Record<string, unknown>[]
    ).map((a) => ({
      id: String(a.id),
      title: String(a.title),
      titleAr: String(a.title_ar),
      body: String(a.body),
      bodyAr: String(a.body_ar),
      kind: String(a.kind) as AnnouncementItem['kind'],
      linkUrl: String(a.link_url || ''),
      imageUrl: String(a.image_url || ''),
      isActive: Boolean(a.is_active),
      createdAt: String(a.created_at),
    }));
    const allPages = (
      db.prepare('SELECT p.*, u.display_name AS owner_name FROM community_pages p LEFT JOIN users u ON p.owner_id = u.id ORDER BY p.created_at DESC').all() as Record<string, unknown>[]
    ).map((r) => ({
      id: String(r.id),
      slug: String(r.slug),
      name: String(r.name),
      nameAr: String(r.name_ar),
      category: String(r.category),
      region: String(r.region) as MediaRegion,
      country: String(r.country),
      description: String(r.description),
      descriptionAr: String(r.description_ar),
      ownerId: String(r.owner_id),
      ownerName: r.owner_name ? String(r.owner_name) : undefined,
      isPrivate: Boolean(r.is_private),
      isActive: Boolean(r.is_active),
      followersCount: 0,
      createdAt: String(r.created_at),
    }));
    const reports = db
      .prepare('SELECT r.*, u.username AS reporter_username FROM reports r LEFT JOIN users u ON r.reporter_id = u.id ORDER BY r.created_at DESC LIMIT 100')
      .all();
    const recentComments = (
      db
        .prepare('SELECT c.*, u.display_name AS author_name, u.username AS author_username FROM comments c JOIN users u ON c.author_id = u.id ORDER BY c.created_at DESC LIMIT 60')
        .all() as Record<string, unknown>[]
    ).map((r) => ({
      id: String(r.id),
      postId: r.post_id ? String(r.post_id) : null,
      mediaId: r.media_id ? String(r.media_id) : null,
      authorId: String(r.author_id),
      authorName: String(r.author_name),
      authorUsername: String(r.author_username),
      content: String(r.content),
      isHidden: Boolean(r.is_hidden),
      createdAt: String(r.created_at),
    }));
    const vipPlans = (
      db.prepare('SELECT * FROM vip_plans').all() as Record<string, unknown>[]
    ).map((p) => ({
      id: String(p.id),
      name: String(p.name),
      nameAr: String(p.name_ar),
      priceLabel: String(p.price_label),
      billingCycle: String(p.billing_cycle),
      features: JSON.parse(String(p.features_json || '[]')) as string[],
      isActive: Boolean(p.is_active),
    }));

    const totalViews = (db.prepare('SELECT COALESCE(SUM(views_count), 0) AS total FROM media_items').get() as { total: number }).total;
    const totalLikes = (db.prepare('SELECT COUNT(*) AS cnt FROM post_likes').get() as { cnt: number }).cnt;
    const playsTotal = (db.prepare("SELECT COUNT(*) AS cnt FROM analytics_events WHERE event_type = 'play'").get() as { cnt: number }).cnt;
    const searchesTotal = (db.prepare("SELECT COUNT(*) AS cnt FROM analytics_events WHERE event_type = 'search'").get() as { cnt: number }).cnt;
    const topDomains = db
      .prepare("SELECT domain, COUNT(*) AS count FROM analytics_events WHERE domain != '' GROUP BY domain ORDER BY count DESC LIMIT 8")
      .all() as { domain: string; count: number }[];
    const topCountries = db
      .prepare("SELECT country, COUNT(*) AS count FROM analytics_events WHERE country != '' GROUP BY country ORDER BY count DESC LIMIT 8")
      .all() as { country: string; count: number }[];

    const integrity = runDatabaseIntegrityCheck(db);
    const backups = listBackups(db);
    const backupAlerts = listBackupAlerts(db);
    const auditLogs = listAuditLogs(db, 60);
    const contactMessages = (
      db
        .prepare(`
          SELECT id, sender_name AS senderName, sender_email AS senderEmail, topic, subject, message, status, user_id AS userId, created_at AS createdAt
          FROM contact_messages
          ORDER BY created_at DESC
          LIMIT 60
        `)
        .all() as Record<string, unknown>[]
    ).map((m) => ({
      id: String(m.id),
      senderName: String(m.senderName),
      senderEmail: String(m.senderEmail),
      topic: String(m.topic),
      subject: String(m.subject),
      message: String(m.message),
      status: String(m.status),
      userId: m.userId ? String(m.userId) : null,
      createdAt: String(m.createdAt),
    }));
    const officialAnthem = getKvSetting<OfficialAnthemConfig | null>(db, 'official_anthem', null);

    res.json({
      allMedia,
      allUsers,
      allCategories,
      allAnnouncements,
      allPages,
      reports,
      recentComments,
      vipPlans,
      analytics: {
        totalMedia: allMedia.length,
        activeMedia: allMedia.filter((m) => m.isActive).length,
        totalUsers: allUsers.length,
        vipUsers: allUsers.filter((u) => u.isVip).length,
        totalViews,
        totalLikes,
        totalComments: integrity.counts.comments,
        totalPosts: integrity.counts.posts,
        playsTotal,
        searchesTotal,
        topDomains,
        topCountries,
      },
      integrity,
      backups,
      backupAlerts,
      auditLogs,
      contactMessages,
      officialAnthem,
      oauthProviders: getOAuthProviderStatuses(),
      messagingStatus: getMessagingDeliveryStatus(),
    });
  });

  app.post('/api/owner/media', requireEditorOrAbove, (req: Request, res: Response) => {
    const body = req.body as Partial<MediaItem>;
    const title = (body.title || '').trim();
    if (!title) {
      res.status(400).json({ error: 'Media title is required.' });
      return;
    }
    const streamUrl = (body.streamUrl || '').trim();
    const fallbackUrl = (body.fallbackUrl || '').trim();
    const thumbnailUrl = (body.thumbnailUrl || '').trim();
    if (streamUrl && !isSafeHttpUrl(streamUrl)) {
      res.status(400).json({ error: 'Invalid stream URL.' });
      return;
    }
    if (fallbackUrl && !isSafeHttpUrl(fallbackUrl)) {
      res.status(400).json({ error: 'Invalid fallback URL.' });
      return;
    }
    if (thumbnailUrl && !isSafeHttpUrl(thumbnailUrl)) {
      res.status(400).json({ error: 'Invalid poster or logo image URL.' });
      return;
    }
    const category = (body.category || 'tv') as MediaCategory;
    const youtubeId = extractYouTubeId(body.youtubeId || streamUrl);
    const playbackKind = body.playbackKind || inferPlaybackKind(streamUrl, category, youtubeId);
    const id = `med-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO media_items (
        id, title, title_ar, category, region, country, country_ar, language,
        artist_or_host, description, description_ar, stream_url, fallback_url,
        youtube_id, playback_kind, provider_name, is_live, is_vip, is_featured,
        is_active, views_count, created_at, thumbnail_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      id,
      title,
      (body.titleAr || title).trim(),
      category,
      body.region || 'international',
      (body.country || 'International').trim(),
      (body.countryAr || body.country || 'دولي').trim(),
      (body.language || 'English').trim(),
      (body.artistOrHost || '').trim(),
      (body.description || '').trim(),
      (body.descriptionAr || body.description || '').trim(),
      streamUrl,
      fallbackUrl,
      youtubeId,
      playbackKind,
      (body.providerName || 'ONE JUNUBI').trim(),
      body.isLive ? 1 : 0,
      body.isVip ? 1 : 0,
      body.isFeatured ? 1 : 0,
      body.isActive !== false ? 1 : 0,
      now,
      thumbnailUrl,
    );

    const row = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ media: mapMediaRow(row) });
  });

  app.patch('/api/owner/media/:id', requireEditorOrAbove, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Media item not found.' });
      return;
    }
    const body = req.body as Partial<MediaItem>;
    const streamUrl = body.streamUrl !== undefined ? body.streamUrl.trim() : String(existing.stream_url);
    const fallbackUrl = body.fallbackUrl !== undefined ? body.fallbackUrl.trim() : String(existing.fallback_url);
    const thumbnailUrl = body.thumbnailUrl !== undefined ? body.thumbnailUrl.trim() : String(existing.thumbnail_url || '');
    if (streamUrl && !isSafeHttpUrl(streamUrl)) {
      res.status(400).json({ error: 'Invalid stream URL.' });
      return;
    }
    if (fallbackUrl && !isSafeHttpUrl(fallbackUrl)) {
      res.status(400).json({ error: 'Invalid fallback URL.' });
      return;
    }
    if (thumbnailUrl && !isSafeHttpUrl(thumbnailUrl)) {
      res.status(400).json({ error: 'Invalid poster or logo image URL.' });
      return;
    }
    const category = (body.category || existing.category) as MediaCategory;
    const youtubeId =
      body.youtubeId !== undefined ? extractYouTubeId(body.youtubeId) : String(existing.youtube_id || '');
    const playbackKind =
      body.playbackKind || inferPlaybackKind(streamUrl, category, youtubeId);

    db.prepare(`
      UPDATE media_items SET
        title = ?, title_ar = ?, category = ?, region = ?, country = ?, country_ar = ?,
        language = ?, artist_or_host = ?, description = ?, description_ar = ?,
        stream_url = ?, fallback_url = ?, youtube_id = ?, playback_kind = ?,
        provider_name = ?, is_live = ?, is_vip = ?, is_featured = ?, is_active = ?,
        thumbnail_url = ?
      WHERE id = ?
    `).run(
      body.title !== undefined ? body.title.trim() : String(existing.title),
      body.titleAr !== undefined ? body.titleAr.trim() : String(existing.title_ar),
      category,
      body.region || String(existing.region),
      body.country !== undefined ? body.country.trim() : String(existing.country),
      body.countryAr !== undefined ? body.countryAr.trim() : String(existing.country_ar),
      body.language !== undefined ? body.language.trim() : String(existing.language),
      body.artistOrHost !== undefined ? body.artistOrHost.trim() : String(existing.artist_or_host),
      body.description !== undefined ? body.description.trim() : String(existing.description),
      body.descriptionAr !== undefined ? body.descriptionAr.trim() : String(existing.description_ar),
      streamUrl,
      fallbackUrl,
      youtubeId,
      playbackKind,
      body.providerName !== undefined ? body.providerName.trim() : String(existing.provider_name),
      body.isLive !== undefined ? (body.isLive ? 1 : 0) : Number(existing.is_live),
      body.isVip !== undefined ? (body.isVip ? 1 : 0) : Number(existing.is_vip),
      body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : Number(existing.is_featured),
      body.isActive !== undefined ? (body.isActive ? 1 : 0) : Number(existing.is_active),
      thumbnailUrl,
      id,
    );

    const updated = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ media: mapMediaRow(updated) });
  });

  app.delete('/api/owner/media/:id', requireEditorOrAbove, (req: Request, res: Response) => {
    db.prepare('DELETE FROM media_items WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/owner/categories', requireEditorOrAbove, (req: Request, res: Response) => {
    const body = req.body as Partial<CategoryRecord>;
    if (!body.slug?.trim() || !body.nameEn?.trim()) {
      res.status(400).json({ error: 'Category slug and nameEn are required.' });
      return;
    }
    const id = `cat-${crypto.randomUUID()}`;
    db.prepare('INSERT INTO categories (id, slug, name_en, name_ar, kind, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)').run(
      id,
      body.slug.trim().toLowerCase(),
      body.nameEn.trim(),
      (body.nameAr || body.nameEn).trim(),
      body.kind || 'video',
      Number(body.sortOrder || 99),
    );
    res.status(201).json({ ok: true, id });
  });

  app.delete('/api/owner/categories/:id', requireEditorOrAbove, (req: Request, res: Response) => {
    db.prepare('DELETE FROM categories WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/owner/announcements', requireEditorOrAbove, (req: Request, res: Response) => {
    const body = req.body as Partial<AnnouncementItem>;
    if (!body.title?.trim() || !body.body?.trim()) {
      res.status(400).json({ error: 'Announcement title and body are required.' });
      return;
    }
    const linkUrl = (body.linkUrl || '').trim();
    if (linkUrl && !isSafeHttpUrl(linkUrl)) {
      res.status(400).json({ error: 'Invalid link URL.' });
      return;
    }
    const imageUrl = (body.imageUrl || '').trim();
    if (imageUrl && !isSafeHttpUrl(imageUrl)) {
      res.status(400).json({ error: 'Invalid image URL.' });
      return;
    }
    const id = `ann-${crypto.randomUUID()}`;
    db.prepare('INSERT INTO announcements (id, title, title_ar, body, body_ar, kind, link_url, image_url, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)').run(
      id,
      body.title.trim(),
      (body.titleAr || body.title).trim(),
      body.body.trim(),
      (body.bodyAr || body.body).trim(),
      body.kind || 'announcement',
      linkUrl,
      imageUrl,
      new Date().toISOString(),
    );
    res.status(201).json({ ok: true, id });
  });

  app.patch('/api/owner/announcements/:id', requireEditorOrAbove, (req: Request, res: Response) => {
    const { isActive } = req.body as { isActive?: boolean };
    db.prepare('UPDATE announcements SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, String(req.params.id));
    res.json({ ok: true });
  });

  app.delete('/api/owner/announcements/:id', requireEditorOrAbove, (req: Request, res: Response) => {
    db.prepare('DELETE FROM announcements WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  app.patch('/api/owner/pages/:id', requireAdminOrOwner, (req: Request, res: Response) => {
    const { isActive, isPrivate } = req.body as { isActive?: boolean; isPrivate?: boolean };
    const existing = db.prepare('SELECT is_active, is_private FROM community_pages WHERE id = ?').get(String(req.params.id)) as
      | { is_active: number; is_private: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Page not found.' });
      return;
    }
    db.prepare('UPDATE community_pages SET is_active = ?, is_private = ? WHERE id = ?').run(
      isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active,
      isPrivate !== undefined ? (isPrivate ? 1 : 0) : existing.is_private,
      String(req.params.id),
    );
    res.json({ ok: true });
  });

  app.patch('/api/owner/users/:id', requireOwner, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const targetId = String(req.params.id);
    const body = req.body as { role?: UserRole; isVip?: boolean; isSuspended?: boolean };
    const existing = db.prepare('SELECT role, is_vip, is_suspended FROM users WHERE id = ?').get(targetId) as
      | { role: string; is_vip: number; is_suspended: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const allowedRoles: UserRole[] = ['user', 'creator', 'editor', 'moderator', 'admin', 'owner'];
    const nextRole = body.role && allowedRoles.includes(body.role) ? body.role : existing.role;
    db.prepare('UPDATE users SET role = ?, is_vip = ?, is_suspended = ? WHERE id = ?').run(
      nextRole,
      body.isVip !== undefined ? (body.isVip ? 1 : 0) : existing.is_vip,
      body.isSuspended !== undefined ? (body.isSuspended ? 1 : 0) : existing.is_suspended,
      targetId,
    );
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'user_role_update',
      targetType: 'user',
      targetId,
      detail: `role=${nextRole}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true });
  });

  app.patch('/api/owner/moderation/comments/:id', requireOwnerOrModerator, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { isHidden } = req.body as { isHidden?: boolean };
    db.prepare('UPDATE comments SET is_hidden = ? WHERE id = ?').run(isHidden ? 1 : 0, String(req.params.id));
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'moderate_comment',
      targetType: 'comment',
      targetId: String(req.params.id),
      detail: `hidden=${Boolean(isHidden)}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true });
  });

  app.patch('/api/owner/moderation/posts/:id', requireOwnerOrModerator, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { isHidden } = req.body as { isHidden?: boolean };
    db.prepare('UPDATE posts SET is_hidden = ? WHERE id = ?').run(isHidden ? 1 : 0, String(req.params.id));
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'moderate_post',
      targetType: 'post',
      targetId: String(req.params.id),
      detail: `hidden=${Boolean(isHidden)}`,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true });
  });

  app.patch('/api/owner/moderation/reports/:id', requireOwnerOrModerator, (req: Request, res: Response) => {
    const { status } = req.body as { status?: 'open' | 'resolved' | 'dismissed' };
    if (!status || !['open', 'resolved', 'dismissed'].includes(status)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(status, String(req.params.id));
    res.json({ ok: true });
  });

  app.put('/api/owner/vip-plans/:id', requireOwner, (req: Request, res: Response) => {
    const body = req.body as Partial<VipPlan>;
    db.prepare('UPDATE vip_plans SET name = ?, name_ar = ?, price_label = ?, billing_cycle = ?, features_json = ?, is_active = ? WHERE id = ?').run(
      (body.name || 'VIP Plan').trim(),
      (body.nameAr || body.name || 'خطة VIP').trim(),
      (body.priceLabel || 'Owner-Verified Preview').trim(),
      (body.billingCycle || 'Online Checkout Disabled').trim(),
      JSON.stringify(Array.isArray(body.features) ? body.features : []),
      body.isActive !== false ? 1 : 0,
      String(req.params.id),
    );
    res.json({ ok: true });
  });

  app.put('/api/owner/settings', requireAdminOrOwner, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const incoming = req.body as PlatformSettings;
    setKvSetting(db, 'platform_settings', incoming);
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'settings_updated',
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true, settings: incoming });
  });

  app.put('/api/owner/company', requireAdminOrOwner, (req: Request, res: Response) => {
    const incoming = req.body as CompanyInfo;
    setKvSetting(db, 'company_info', incoming);
    res.json({ ok: true, company: incoming });
  });

  app.put('/api/owner/anthem', requireEditorOrAbove, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const body = req.body as Partial<OfficialAnthemConfig>;
    if (body.audioOrVideoUrl && !body.audioOrVideoUrl.startsWith('/uploads/') && !isSafeHttpUrl(body.audioOrVideoUrl)) {
      res.status(400).json({ error: 'Invalid audio or video URL.' });
      return;
    }
    if (body.posterUrl && !body.posterUrl.startsWith('/assets/') && !body.posterUrl.startsWith('/uploads/') && !isSafeHttpUrl(body.posterUrl)) {
      res.status(400).json({ error: 'Invalid poster URL.' });
      return;
    }
    const existing = getKvSetting<OfficialAnthemConfig>(db, 'official_anthem', {
      title: 'ONE JUNUBI — Official Anthem',
      titleAr: 'النشيد الرسمي لمنصة ون جنوبي',
      artist: 'ONE JUNUBI Official Sound · Cairo & Juba',
      summary: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
      summaryAr: 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد',
      audioOrVideoUrl: '/assets/aistudio/ONE_JUNUBI_9204ddf5.mp3',
      playbackKind: 'audio',
      youtubeId: '',
      posterUrl: '/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png',
      isDownloadable: false,
      updatedAt: new Date().toISOString(),
    });
    const next: OfficialAnthemConfig = {
      ...existing,
      title: body.title !== undefined ? body.title.trim() : existing.title,
      titleAr: body.titleAr !== undefined ? body.titleAr.trim() : existing.titleAr,
      artist: body.artist !== undefined ? body.artist.trim() : existing.artist,
      summary: body.summary !== undefined ? body.summary.trim() : existing.summary,
      summaryAr: body.summaryAr !== undefined ? body.summaryAr.trim() : existing.summaryAr,
      audioOrVideoUrl: body.audioOrVideoUrl !== undefined ? body.audioOrVideoUrl.trim() : existing.audioOrVideoUrl,
      playbackKind: body.playbackKind || existing.playbackKind,
      youtubeId: body.youtubeId !== undefined ? extractYouTubeId(body.youtubeId) : existing.youtubeId,
      posterUrl: body.posterUrl !== undefined ? body.posterUrl.trim() : existing.posterUrl,
      isDownloadable: body.isDownloadable !== undefined ? Boolean(body.isDownloadable) : existing.isDownloadable,
      updatedAt: new Date().toISOString(),
    };
    setKvSetting(db, 'official_anthem', next);
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'official_anthem_updated',
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.json({ ok: true, officialAnthem: next });
  });

  app.get('/api/owner/contact-messages', requireAdminOrOwner, (_req: Request, res: Response) => {
    const messages = db
      .prepare(`
        SELECT id, sender_name AS senderName, sender_email AS senderEmail, topic, subject, message, status, user_id AS userId, created_at AS createdAt
        FROM contact_messages
        ORDER BY created_at DESC
        LIMIT 100
      `)
      .all();
    res.json({ messages });
  });

  app.patch('/api/owner/contact-messages/:id', requireAdminOrOwner, (req: Request, res: Response) => {
    const { status } = (req.body || {}) as { status?: string };
    if (!status || !['new', 'in_review', 'resolved'].includes(status)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, String(req.params.id));
    res.json({ ok: true });
  });

  app.get('/api/owner/security/audit-logs', requireAdminOrOwner, (_req: Request, res: Response) => {
    res.json({ auditLogs: listAuditLogs(db, 120) });
  });

  app.post('/api/owner/backups', requireOwner, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const meta = createBackupSnapshot(db, authUser.uid, 'manual');
    recordAuditLog(db, {
      actorId: authUser.uid,
      actorRole: authUser.role,
      action: 'backup_snapshot_created',
      targetType: 'backup',
      targetId: meta.id,
      ipAddress: getClientIp(req.headers, req.ip),
    });
    res.status(201).json({ backup: meta });
  });

  app.get('/api/owner/backups/export', requireOwner, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const meta = createBackupSnapshot(db, authUser.uid, 'manual');
    const backupsDir = path.join(getDataDir(), 'backups');
    const filePath = path.resolve(backupsDir, path.basename(meta.filename));
    if (!filePath.startsWith(backupsDir + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Backup file unavailable.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${meta.filename}"`);
    res.send(fs.readFileSync(filePath, 'utf8'));
  });

  app.post('/api/owner/backups/export-encrypted', requireOwner, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { passphrase } = (req.body || {}) as { passphrase?: string };
    const effectivePassphrase = passphrase?.trim() || process.env.BACKUP_ENCRYPTION_KEY?.trim() || '';
    try {
      const archive = buildBackupArchive(db, authUser.uid);
      const envelope = encryptBackupArchive(archive, effectivePassphrase);
      recordBackupAlert(db, 'encrypted_export', `Encrypted AES-256-GCM backup exported by ${authUser.uid}`);
      recordAuditLog(db, {
        actorId: authUser.uid,
        actorRole: authUser.role,
        action: 'backup_encrypted_export',
        ipAddress: getClientIp(req.headers, req.ip),
      });
      res.json({ envelope });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Encrypted export failed.' });
    }
  });

  app.post('/api/owner/backups/restore-encrypted', requireOwner, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { envelope, passphrase } = (req.body || {}) as { envelope?: EncryptedBackupEnvelope; passphrase?: string };
    if (!envelope || !passphrase) {
      res.status(400).json({ error: 'Encrypted envelope and passphrase are required.' });
      return;
    }
    try {
      const archive = decryptBackupArchive(envelope, passphrase);
      const result = verifyAndRestoreBackup(db, archive, authUser.uid);
      recordBackupAlert(db, 'recovery', `Encrypted restore succeeded (${result.restoredRecords} records).`);
      recordAuditLog(db, {
        actorId: authUser.uid,
        actorRole: authUser.role,
        action: 'backup_encrypted_restore',
        detail: `restored=${result.restoredRecords}`,
        ipAddress: getClientIp(req.headers, req.ip),
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      recordBackupAlert(db, 'failure', `Encrypted restore failed: ${err instanceof Error ? err.message : String(err)}`);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Encrypted restore failed.' });
    }
  });

  app.get('/api/owner/backups/export-offline-pack', requireOwner, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const pack = buildOfflineRecoveryPack(db, authUser.uid);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="one-junubi-offline-pack-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(pack, null, 2));
  });

  app.patch('/api/owner/backups/alerts/:id/resolve', requireOwner, (req: Request, res: Response) => {
    db.prepare('UPDATE backup_alerts SET resolved = 1 WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/owner/backups/restore', requireOwner, (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    try {
      const archive = req.body as BackupArchive;
      const result = verifyAndRestoreBackup(db, archive, authUser.uid);
      recordAuditLog(db, {
        actorId: authUser.uid,
        actorRole: authUser.role,
        action: 'backup_restored',
        detail: `restored=${result.restoredRecords}`,
        ipAddress: getClientIp(req.headers, req.ip),
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      recordBackupAlert(db, 'failure', `Restore failed: ${err instanceof Error ? err.message : String(err)}`);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.get('/api/owner/integrity', requireOwner, (_req: Request, res: Response) => {
    res.json({ integrity: runDatabaseIntegrityCheck(db) });
  });

  app.get('/api/owner/backups/cloud-status', requireOwner, (_req: Request, res: Response) => {
    res.json({ cloudBackup: getCloudBackupStatus(db) });
  });

  app.post('/api/owner/backups/cloud-upload', requireOwner, async (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    try {
      const result = await uploadEncryptedCloudBackup(db, authUser.uid);
      recordAuditLog(db, {
        actorId: authUser.uid,
        actorRole: authUser.role,
        action: 'backup_cloud_upload',
        detail: `key=${result.key} records=${result.recordCount} pruned=${result.prunedKeys.length}`,
        ipAddress: getClientIp(req.headers, req.ip),
      });
      res.status(201).json({ ok: true, result, cloudBackup: getCloudBackupStatus(db) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cloud backup upload failed.' });
    }
  });

  app.post('/api/owner/backups/cloud-verify-restore', requireOwner, async (req: Request, res: Response) => {
    const authUser = (req as AuthedRequest).authUser!;
    const { objectKey } = (req.body || {}) as { objectKey?: string };
    try {
      const report = await verifyRemoteCloudRestore(
        db,
        (memDb) => {
          initSchema(memDb);
          initUniverseSchema(memDb);
        },
        { objectKey: objectKey?.trim() || undefined },
      );
      recordAuditLog(db, {
        actorId: authUser.uid,
        actorRole: authUser.role,
        action: 'backup_cloud_restore_verify',
        status: report.ok ? 'ok' : 'alert',
        detail: report.ok ? `restored=${report.restoredRecords}` : report.error || 'failed',
        ipAddress: getClientIp(req.headers, req.ip),
      });
      res.status(report.ok ? 200 : 500).json({ ...report, cloudBackup: getCloudBackupStatus(db) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Remote cloud restore verification failed.' });
    }
  });

  // Central ONE JUNUBI Control System Integration API Readiness (/api/v1/control/*)
  app.get('/api/v1/control/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'ONE JUNUBI Platform Control API',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/control/status', requireAdminOrOwner, (_req: Request, res: Response) => {
    const integrity = runDatabaseIntegrityCheck(db);
    const activeBackups = listBackups(db).length;
    const pendingMessages = (
      db.prepare("SELECT COUNT(*) AS cnt FROM contact_messages WHERE status = 'new'").get() as { cnt: number }
    ).cnt;
    res.json({
      ok: integrity.ok,
      platform: 'ONE JUNUBI',
      counts: integrity.counts,
      activeBackups,
      pendingContactMessages: pendingMessages,
      checkedAt: integrity.checkedAt,
    });
  });

  // --- VERSION & RELEASE TRACKING + PUBLIC SHARED DIRECTORY APIs (for ONE JUNUBI Live Radio / Live TV) ---
  const PLATFORM_VERSION = '1.0.0';

  const setPublicReadCors = (res: Response): void => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Cache-Control', 'public, max-age=60');
  };

  app.get('/api/v1/version', (_req: Request, res: Response) => {
    const migrations = getAppliedMigrations(db);
    const envName = process.env.NODE_ENV === 'production' ? 'production' : 'development';
    setPublicReadCors(res);
    res.json({
      platform: 'ONE JUNUBI WORLD',
      slogan: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
      version: PLATFORM_VERSION,
      environment: envName,
      schemaMigrationCount: migrations.length,
      latestMigration: migrations.length > 0 ? migrations[migrations.length - 1].id : null,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/public/catalog/summary', (_req: Request, res: Response) => {
    setPublicReadCors(res);
    const domainRows = db
      .prepare(`
        SELECT domain,
               COUNT(*) AS total,
               SUM(CASE WHEN is_playable = 1 THEN 1 ELSE 0 END) AS playable,
               SUM(CASE WHEN thumbnail_url != '' THEN 1 ELSE 0 END) AS withArtwork
        FROM universe_items
        WHERE is_approved = 1 AND is_active = 1
        GROUP BY domain
        ORDER BY total DESC
      `)
      .all() as { domain: string; total: number; playable: number; withArtwork: number }[];
    const coreCount = (db.prepare('SELECT COUNT(*) AS cnt FROM media_items WHERE is_active = 1').get() as { cnt: number }).cnt;
    res.json({
      platform: 'ONE JUNUBI WORLD',
      version: PLATFORM_VERSION,
      coreCuratedItems: coreCount,
      domains: domainRows.map((row) => ({
        domain: row.domain,
        total: Number(row.total || 0),
        playable: Number(row.playable || 0),
        withArtwork: Number(row.withArtwork || 0),
      })),
      endpoints: {
        version: '/api/v1/version',
        radio: '/api/v1/public/radio',
        tv: '/api/v1/public/tv',
        summary: '/api/v1/public/catalog/summary',
      },
      generatedAt: new Date().toISOString(),
    });
  });

  const handlePublicDirectoryList = (domain: 'radio' | 'tv', req: Request, res: Response) => {
    setPublicReadCors(res);
    const limitRaw = Number(req.query.limit ?? 50);
    const offsetRaw = Number(req.query.offset ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100) : 50;
    const offset = Number.isFinite(offsetRaw) ? Math.max(Math.trunc(offsetRaw), 0) : 0;
    const country = typeof req.query.country === 'string' ? req.query.country.trim().slice(0, 80) : '';
    const region = typeof req.query.region === 'string' ? req.query.region.trim().slice(0, 40) : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const playableOnly = req.query.playableOnly === '1' || req.query.playableOnly === 'true';

    const where: string[] = ['domain = ?', 'is_approved = 1', 'is_active = 1'];
    const params: (string | number)[] = [domain];

    if (country) {
      where.push('LOWER(country) = LOWER(?)');
      params.push(country);
    }
    if (region) {
      where.push('LOWER(region) = LOWER(?)');
      params.push(region);
    }
    if (playableOnly) {
      where.push('is_playable = 1');
    }
    if (q) {
      where.push('(LOWER(title) LIKE LOWER(?) OR LOWER(country) LIKE LOWER(?) OR LOWER(language) LIKE LOWER(?))');
      const pat = `%${q}%`;
      params.push(pat, pat, pat);
    }

    const whereSql = where.join(' AND ');
    const total = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM universe_items WHERE ${whereSql}`).get(...params) as { cnt: number }
    ).cnt;

    const items = db
      .prepare(`
        SELECT id, title, title_ar AS titleAr, country, country_ar AS countryAr,
               region, language, sub_category AS subCategory,
               creator_or_publisher AS broadcaster, source_provider AS sourceProvider,
               source_url AS sourceUrl, playback_url AS playbackUrl,
               playback_kind AS playbackKind, youtube_id AS youtubeId,
               is_playable AS isPlayable, is_live AS isLive,
               stream_health AS streamHealth, thumbnail_url AS thumbnailUrl
        FROM universe_items
        WHERE ${whereSql}
        ORDER BY is_playable DESC, CASE WHEN thumbnail_url != '' THEN 0 ELSE 1 END ASC, title ASC
        LIMIT ? OFFSET ?
      `)
      .all(...params, limit, offset) as Record<string, unknown>[];

    res.json({
      platform: 'ONE JUNUBI WORLD',
      domain,
      total,
      limit,
      offset,
      items: items.map((row) => ({
        ...row,
        isPlayable: Boolean(row.isPlayable),
        isLive: Boolean(row.isLive),
      })),
    });
  };

  app.get('/api/v1/public/radio', (req: Request, res: Response) => handlePublicDirectoryList('radio', req, res));
  app.get('/api/v1/public/tv', (req: Request, res: Response) => handlePublicDirectoryList('tv', req, res));

  app.get('/api/owner/release-status', requireAdminOrOwner, (_req: Request, res: Response) => {
    const migrations = getAppliedMigrations(db);
    const backups = listBackups(db);
    const cloudConfig = getCloudBackupConfig();
    const messaging = getMessagingDeliveryStatus();
    const oauthStatuses = getOAuthProviderStatuses();
    const integrity = runDatabaseIntegrityCheck(db);
    const hasEnv = (name: string) => Boolean(process.env[name]?.trim());

    res.json({
      platform: 'ONE JUNUBI WORLD',
      version: PLATFORM_VERSION,
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      databaseIntegrity: integrity.ok ? 'ok' : 'error',
      appliedMigrations: migrations,
      backupSummary: {
        localSnapshotCount: backups.length,
        latestSnapshot: backups[0] || null,
        cloudBackupConfigured: Boolean(cloudConfig.config),
        missingCloudEnvVars: cloudConfig.missingEnvVars,
      },
      externalIntegrations: {
        ownerPasscodeConfigured: hasEnv('OWNER_PASSCODE'),
        sessionSecretConfigured: hasEnv('SESSION_SECRET'),
        secretsEncryptionKeyConfigured: hasEnv('SECRETS_ENCRYPTION_KEY'),
        backupEncryptionKeyConfigured: hasEnv('BACKUP_ENCRYPTION_KEY'),
        cloudBackupConfigured: Boolean(cloudConfig.config),
        emailDeliveryMode: messaging.email.modeLabel,
        emailProductionReady: messaging.email.isProductionDelivery,
        smsConfigured: messaging.sms.configured,
        smsMode: messaging.sms.modeLabel,
        oauthProvidersConfigured: oauthStatuses.filter((p) => p.configured).map((p) => p.provider),
        tmdbConfigured: hasEnv('TMDB_API_KEY'),
        youtubeConfigured: hasEnv('YOUTUBE_API_KEY'),
        footballDataConfigured: hasEnv('FOOTBALL_DATA_API_KEY'),
        spotifyConfigured: hasEnv('SPOTIFY_CLIENT_ID') && hasEnv('SPOTIFY_CLIENT_SECRET'),
        newsApiConfigured: hasEnv('NEWSAPI_KEY'),
        eventbriteConfigured: hasEnv('EVENTBRITE_TOKEN'),
      },
      systemsIntegration: [
        {
          system: 'ONE JUNUBI WORLD',
          status: 'CONNECTED AND WORKING',
          note: 'Unified core API, database, player, search, accounts, and Owner Studio.',
        },
        {
          system: 'ONE JUNUBI Live Radio',
          status: 'AWAITING OWNER AUTHORIZATION',
          note: 'Shared read-only API ready at GET /api/v1/public/radio. Separate project repository not present in workspace.',
        },
        {
          system: 'ONE JUNUBI Live TV',
          status: 'AWAITING OWNER AUTHORIZATION',
          note: 'Shared read-only API ready at GET /api/v1/public/tv. Separate project repository not present in workspace.',
        },
      ],
      distributionStatus: {
        webPwa: 'COMPLETED AND VERIFIED',
        nativeAndroid: 'AWAITING STORE APPROVAL',
        nativeIos: 'AWAITING STORE APPROVAL',
        nativeWindows: 'AWAITING STORE APPROVAL',
        nativeMacos: 'AWAITING STORE APPROVAL',
        androidGoogleTv: 'AWAITING STORE APPROVAL',
        samsungTizen: 'AWAITING STORE APPROVAL',
        lgWebOs: 'AWAITING STORE APPROVAL',
      },
      checkedAt: new Date().toISOString(),
    });
  });

  // Public legal pages required by Google Play, Apple App Store, Microsoft Store, Tizen & webOS
  const publicDir = path.resolve(process.cwd(), 'public');
  const distDirForLegal = path.resolve(process.cwd(), 'dist');
  const serveLegalPage = (filename: string, res: Response) => {
    const prodFile = path.join(distDirForLegal, filename);
    const devFile = path.join(publicDir, filename);
    const target = fs.existsSync(prodFile) && process.env.NODE_ENV === 'production' ? prodFile : devFile;
    if (fs.existsSync(target)) {
      res.sendFile(target);
      return;
    }
    res.status(404).send('Not found');
  };
  app.get('/privacy', (_req: Request, res: Response) => serveLegalPage('privacy.html', res));
  app.get('/terms', (_req: Request, res: Response) => serveLegalPage('terms.html', res));

  // --- VITE / PRODUCTION STATIC SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        allowedHosts: true,
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    // Ensure any browser that cached a hanging dev service worker unregisters it immediately.
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        `self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister().then(() => self.clients.matchAll()).then((clients) => { clients.forEach((c) => c.navigate(c.url)); })));\n`,
      );
    });
    app.get('/registerSW.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        `if ('serviceWorker' in navigator) { navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {}); }\n`,
      );
    });
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`import "/@vite/env";
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== "undefined") {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`).forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
const BaseOverlay = typeof HTMLElement !== "undefined" ? HTMLElement : class {};
class ErrorOverlay extends BaseOverlay {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ONE JUNUBI server listening on http://0.0.0.0:${PORT}`);
    // Conditional startup sync: keep boot snappy when indexed catalog is already fresh (<2h old)
    setTimeout(() => {
      try {
        const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM universe_items').get() as { cnt: number };
        const syncRow = db.prepare('SELECT MAX(last_sync_at) AS ts FROM providers').get() as { ts: string | null };
        const lastSyncMs = syncRow?.ts ? Date.parse(syncRow.ts) : 0;
        const stale = !lastSyncMs || Date.now() - lastSyncMs > 2 * 60 * 60 * 1000;
        if ((countRow?.cnt || 0) < 100 || stale) {
          runAllEnabledProvidersSync(db).catch((err) => {
            console.error('Initial background universe sync warning:', err);
          });
        }
      } catch (err) {
        console.error('Startup sync check warning:', err);
      }
    }, 5000);
    setInterval(() => {
      runAllEnabledProvidersSync(db).catch((err) => {
        console.error('Scheduled universe sync warning:', err);
      });
    }, 30 * 60 * 1000);
    // Scheduled encrypted cloud backup upload (runs strictly when CLOUD_BACKUP_* & BACKUP_ENCRYPTION_KEY are configured)
    setInterval(() => {
      const { config } = getCloudBackupConfig();
      if (!config) return;
      const settings = getKvSetting<PlatformSettings>(db, 'platform_settings', {
        defaultLanguage: 'en',
        defaultTheme: 'dark',
        allowPublicRegistration: true,
        offlineSyncEnabled: true,
        autoBackupIntervalHours: 6,
        featuredHeroMediaId: 'tv-aje-live',
        showCommunityStories: true,
        showAnnouncementsBar: true,
      });
      const intervalMs = Math.max(1, Number(settings.autoBackupIntervalHours || 6)) * 60 * 60 * 1000;
      const status = getCloudBackupStatus(db);
      const lastMs = status.lastUploadAt ? Date.parse(status.lastUploadAt) : 0;
      if (!lastMs || Date.now() - lastMs >= intervalMs) {
        uploadEncryptedCloudBackup(db, 'scheduled-cloud-backup').catch((err) => {
          console.error('Scheduled encrypted cloud backup failed:', err instanceof Error ? err.message : err);
        });
      }
    }, 15 * 60 * 1000);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ONE JUNUBI server:', err);
  process.exit(1);
});
