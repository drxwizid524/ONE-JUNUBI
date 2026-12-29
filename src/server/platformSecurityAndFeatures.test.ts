import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { generateOtpCode, hashOtpCode, verifyOtpCodeHash } from './auth.ts';
import {
  BACKUP_TABLES,
  buildBackupArchive,
  decryptBackupArchive,
  encryptBackupArchive,
} from './backups.ts';
import {
  PRIVILEGED_ROLES,
  checkAndConsumeRateLimit,
  evaluateAuthorizedDownload,
  isRoleAtLeast,
  recordAuditLog,
  resetRateLimitKey,
} from './security.ts';

function createSecurityTestDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE rate_limits (
      key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      window_start_ms INTEGER NOT NULL,
      locked_until_ms INTEGER,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE audit_logs (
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
    CREATE TABLE contact_messages (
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
    CREATE TABLE event_tickets (
      id TEXT PRIMARY KEY,
      event_title TEXT NOT NULL,
      event_title_ar TEXT NOT NULL,
      event_date TEXT NOT NULL,
      venue TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT 'International',
      category TEXT NOT NULL DEFAULT 'sports',
      ticket_status TEXT NOT NULL DEFAULT 'official_partner',
      price_label TEXT NOT NULL DEFAULT 'Official Box Office',
      official_ticket_url TEXT NOT NULL,
      available_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
  `);
  return db;
}

test('5-role RBAC hierarchy enforces least-privilege permissions', () => {
  assert.deepEqual(PRIVILEGED_ROLES, ['owner', 'admin', 'editor', 'moderator']);
  assert.equal(isRoleAtLeast('owner', ['owner']), true);
  assert.equal(isRoleAtLeast('admin', ['owner']), false);
  assert.equal(isRoleAtLeast('editor', ['owner', 'admin', 'editor']), true);
  assert.equal(isRoleAtLeast('moderator', ['owner', 'admin', 'editor']), false);
  assert.equal(isRoleAtLeast('user', PRIVILEGED_ROLES), false);
});

test('OTP generation and salted SHA-256 verification validate 6-digit codes securely', () => {
  const code = generateOtpCode();
  assert.match(code, /^\d{6}$/);
  const salt = 'test-salt-abcdef123456';
  const hash = hashOtpCode(code, salt);
  assert.equal(verifyOtpCodeHash(code, salt, hash), true);
  assert.equal(verifyOtpCodeHash('000000' === code ? '111111' : '000000', salt, hash), false);
  assert.equal(verifyOtpCodeHash(code, 'wrong-salt', hash), false);
});

test('Rate limiter blocks brute-force bursts and unlocks cleanly upon reset', () => {
  const db = createSecurityTestDb();
  const key = 'login:127.0.0.1:tester';
  assert.equal(checkAndConsumeRateLimit(db, key, 3, 300, 600).allowed, true);
  assert.equal(checkAndConsumeRateLimit(db, key, 3, 300, 600).allowed, true);
  assert.equal(checkAndConsumeRateLimit(db, key, 3, 300, 600).allowed, true);

  const locked = checkAndConsumeRateLimit(db, key, 3, 300, 600);
  assert.equal(locked.allowed, false);
  assert.equal(locked.remaining, 0);
  assert.ok(locked.retryAfterSeconds > 0);
  assert.ok(locked.lockedUntil);

  resetRateLimitKey(db, key);
  assert.equal(checkAndConsumeRateLimit(db, key, 3, 300, 600).allowed, true);

  recordAuditLog(db, {
    actorId: 'u-1',
    actorRole: 'admin',
    action: 'rate_limit_verified',
    targetType: 'auth',
    targetId: key,
  });
  const count = (db.prepare('SELECT COUNT(*) AS cnt FROM audit_logs').get() as { cnt: number }).cnt;
  assert.equal(count, 1);
  db.close();
});

test('BACKUP_TABLES exclude sensitive transient tables and AES-256-GCM backup detects tampering', () => {
  const excluded = ['otp_challenges', 'user_sessions', 'rate_limits', 'provider_secrets'];
  for (const tbl of excluded) {
    assert.equal((BACKUP_TABLES as readonly string[]).includes(tbl), false);
  }
  for (const reqTbl of ['contact_messages', 'event_tickets', 'audit_logs', 'backup_alerts']) {
    assert.equal((BACKUP_TABLES as readonly string[]).includes(reqTbl), true);
  }

  // Create minimal DB with all BACKUP_TABLES to test full encrypted round-trip
  const memDb = new DatabaseSync(':memory:');
  for (const table of BACKUP_TABLES) {
    memDb.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, val TEXT);`);
  }
  memDb.prepare('INSERT INTO users (id, val) VALUES (?, ?)').run('u-owner', 'ONE JUNUBI Owner');
  memDb.prepare('INSERT INTO contact_messages (id, val) VALUES (?, ?)').run('msg-1', 'Hello team');

  const archive = buildBackupArchive(memDb, 'u-owner');
  assert.equal(archive.platform, 'ONE_JUNUBI');
  assert.equal(archive.recordCount, 2);

  const envelope = encryptBackupArchive(archive, 'StrongPassphrase!2026');
  assert.equal(envelope.format, 'ONE_JUNUBI_ENC_V1');
  assert.equal(envelope.algorithm, 'aes-256-gcm');
  assert.equal(envelope.ciphertext.includes('ONE JUNUBI Owner'), false);

  const decrypted = decryptBackupArchive(envelope, 'StrongPassphrase!2026');
  assert.equal(decrypted.sha256, archive.sha256);
  assert.equal(decrypted.tables.users.length, 1);

  assert.throws(() => decryptBackupArchive(envelope, 'WrongPassphrase123'));
  assert.throws(() =>
    decryptBackupArchive(
      { ...envelope, plainSha256: '0'.repeat(64) },
      'StrongPassphrase!2026',
    ),
  );
  memDb.close();
});

test('Authorized Download Guard strictly blocks third-party scraping and allows licensed assets', () => {
  assert.equal(
    evaluateAuthorizedDownload({
      streamUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      playbackKind: 'youtube',
      isLive: false,
      isDownloadable: true,
    }).allowed,
    false,
  );
  assert.equal(
    evaluateAuthorizedDownload({
      streamUrl: 'https://www.tiktok.com/@creator/video/12345',
      playbackKind: 'mp4',
      isLive: false,
      isDownloadable: true,
    }).allowed,
    false,
  );
  assert.equal(
    evaluateAuthorizedDownload({
      streamUrl: 'https://a6.asurahosting.com:8880/radio.mp3',
      playbackKind: 'audio',
      isLive: true,
      isDownloadable: true,
    }).allowed,
    false,
  );
  assert.equal(
    evaluateAuthorizedDownload({
      streamUrl: '/uploads/one-junubi-anthem.mp3',
      playbackKind: 'audio',
      isLive: false,
      isDownloadable: false,
    }).allowed,
    true,
  );
  assert.equal(
    evaluateAuthorizedDownload({
      streamUrl: 'https://archive.org/download/tears_of_steel/tears_of_steel_720p.mp4',
      playbackKind: 'mp4',
      isLive: false,
      isDownloadable: true,
    }).allowed,
    true,
  );
  assert.equal(
    evaluateAuthorizedDownload({
      streamUrl: 'https://archive.org/download/tears_of_steel/tears_of_steel_720p.mp4',
      playbackKind: 'mp4',
      isLive: false,
      isDownloadable: false,
    }).allowed,
    false,
  );
});
