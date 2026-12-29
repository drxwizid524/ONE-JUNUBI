import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AuditLogItem, UserRole } from '../shared/types.ts';

export const PRIVILEGED_ROLES: UserRole[] = ['owner', 'admin', 'editor', 'moderator'];
export const ALL_USER_ROLES: UserRole[] = ['user', 'creator', 'editor', 'moderator', 'admin', 'owner'];

export function isRoleAtLeast(role: UserRole | undefined, allowed: UserRole[]): boolean {
  if (!role) return false;
  return allowed.includes(role);
}

export function getClientIp(headers: Record<string, string | string[] | undefined>, fallbackIp = ''): string {
  const fwd = headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (fallbackIp || 'unknown').slice(0, 64);
}

export function recordAuditLog(
  db: DatabaseSync,
  params: {
    actorId: string;
    actorRole: string;
    action: string;
    targetType?: string;
    targetId?: string;
    status?: 'ok' | 'denied' | 'alert';
    detail?: string;
    ipAddress?: string;
  },
): void {
  try {
    db.prepare(`
      INSERT INTO audit_logs (id, actor_id, actor_role, action, target_type, target_id, status, detail, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `aud-${crypto.randomUUID()}`,
      (params.actorId || 'anonymous').slice(0, 96),
      (params.actorRole || 'guest').slice(0, 32),
      params.action.slice(0, 96),
      (params.targetType || '').slice(0, 48),
      (params.targetId || '').slice(0, 128),
      params.status || 'ok',
      (params.detail || '').slice(0, 400),
      (params.ipAddress || '').slice(0, 64),
      new Date().toISOString(),
    );
  } catch {
    // audit logging should never crash request flow if table not yet created in an isolated mock
  }
}

export function listAuditLogs(db: DatabaseSync, limit = 80): AuditLogItem[] {
  const rows = db
    .prepare(`
      SELECT id, actor_id AS actorId, actor_role AS actorRole, action,
             target_type AS targetType, target_id AS targetId, status,
             detail, ip_address AS ipAddress, created_at AS createdAt
      FROM audit_logs
      ORDER BY created_at DESC
      LIMIT ?
    `)
    .all(Math.min(Math.max(limit, 1), 200)) as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    actorId: String(r.actorId),
    actorRole: String(r.actorRole),
    action: String(r.action),
    targetType: String(r.targetType || ''),
    targetId: String(r.targetId || ''),
    status: (r.status === 'denied' || r.status === 'alert' ? r.status : 'ok') as AuditLogItem['status'],
    detail: String(r.detail || ''),
    ipAddress: String(r.ipAddress || ''),
    createdAt: String(r.createdAt),
  }));
}

// Persistent SQLite sliding-window rate limiter & brute-force lockout protection
export function checkAndConsumeRateLimit(
  db: DatabaseSync,
  key: string,
  maxAttempts: number,
  windowSeconds: number,
  lockoutSeconds = 600,
): { allowed: boolean; remaining: number; retryAfterSeconds: number; lockedUntil: string | null } {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const existing = db
    .prepare('SELECT attempts, window_start_ms, locked_until_ms FROM rate_limits WHERE key = ?')
    .get(key) as { attempts: number; window_start_ms: number; locked_until_ms: number | null } | undefined;

  if (existing?.locked_until_ms && existing.locked_until_ms > nowMs) {
    const retryAfterSeconds = Math.ceil((existing.locked_until_ms - nowMs) / 1000);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
      lockedUntil: new Date(existing.locked_until_ms).toISOString(),
    };
  }

  const windowStart = existing && nowMs - existing.window_start_ms < windowSeconds * 1000
    ? existing.window_start_ms
    : nowMs;
  const nextAttempts = windowStart === existing?.window_start_ms ? existing.attempts + 1 : 1;

  if (nextAttempts > maxAttempts) {
    const lockedUntilMs = nowMs + lockoutSeconds * 1000;
    db.prepare(`
      INSERT INTO rate_limits (key, attempts, window_start_ms, locked_until_ms, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        attempts = excluded.attempts,
        window_start_ms = excluded.window_start_ms,
        locked_until_ms = excluded.locked_until_ms,
        updated_at = excluded.updated_at
    `).run(key, nextAttempts, windowStart, lockedUntilMs, nowIso);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: lockoutSeconds,
      lockedUntil: new Date(lockedUntilMs).toISOString(),
    };
  }

  db.prepare(`
    INSERT INTO rate_limits (key, attempts, window_start_ms, locked_until_ms, updated_at)
    VALUES (?, ?, ?, NULL, ?)
    ON CONFLICT(key) DO UPDATE SET
      attempts = excluded.attempts,
      window_start_ms = excluded.window_start_ms,
      locked_until_ms = NULL,
      updated_at = excluded.updated_at
  `).run(key, nextAttempts, windowStart, nowIso);

  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - nextAttempts),
    retryAfterSeconds: 0,
    lockedUntil: null,
  };
}

export function resetRateLimitKey(db: DatabaseSync, key: string): void {
  db.prepare('DELETE FROM rate_limits WHERE key = ?').run(key);
}

/**
 * Authorized Download Policy Guard:
 * Permits direct download ONLY for:
 * 1. ONE JUNUBI own uploaded/hosted files (`/uploads/...`, `/assets/...`)
 * 2. Explicitly open-license direct files (`archive.org/download/`, `studio.blender.org`) when marked downloadable
 * Explicitly blocks third-party platform scraping (YouTube, TikTok, Facebook, Instagram, Twitch, external streams).
 */
export function evaluateAuthorizedDownload(params: {
  streamUrl: string;
  playbackKind: string;
  isLive: boolean;
  isDownloadable?: boolean;
}): { allowed: boolean; reason: string } {
  const url = (params.streamUrl || '').trim();
  if (!url) {
    return { allowed: false, reason: 'No direct media file exists for download.' };
  }
  if (params.isLive || params.playbackKind === 'hls' || params.playbackKind === 'external' || params.playbackKind === 'youtube') {
    return { allowed: false, reason: 'Third-party platforms and live streams cannot be downloaded directly.' };
  }
  const lower = url.toLowerCase();
  if (
    lower.includes('youtube.com') ||
    lower.includes('youtu.be') ||
    lower.includes('tiktok.com') ||
    lower.includes('facebook.com') ||
    lower.includes('instagram.com')
  ) {
    return { allowed: false, reason: 'Downloads from external social or video platforms are blocked by policy.' };
  }
  if (lower.startsWith('/uploads/') || lower.startsWith('/assets/')) {
    return { allowed: true, reason: 'ONE JUNUBI authorized upload asset.' };
  }
  if (
    params.isDownloadable &&
    (lower.startsWith('https://archive.org/download/') || lower.startsWith('https://studio.blender.org/'))
  ) {
    return { allowed: true, reason: 'Open-license Creative Commons / Public Domain archive file.' };
  }
  return {
    allowed: false,
    reason: 'Item is not licensed for direct download. Only ONE JUNUBI uploads and open-license works may be downloaded.',
  };
}
