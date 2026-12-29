import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { DatabaseSync as SqliteDatabaseSync } from 'node:sqlite';
import type { BackupAlertItem, BackupSnapshotMeta, EncryptedBackupEnvelope, IntegrityReport } from '../shared/types.ts';
import { getDataDir } from './db.ts';

// IMPORTANT: Temporary OTP challenges (otp_challenges), active device sessions (user_sessions),
// rate limits (rate_limits), and raw provider_secrets are intentionally excluded from plain backups.
export const BACKUP_TABLES = [
  'users',
  'media_items',
  'categories',
  'community_pages',
  'posts',
  'post_likes',
  'comments',
  'follows',
  'saved_items',
  'favorites',
  'view_history',
  'notifications',
  'reports',
  'announcements',
  'vip_plans',
  'kv_settings',
  'providers',
  'universe_items',
  'artists',
  'series_episodes',
  'company_social_accounts',
  'company_social_posts',
  'analytics_events',
  'sports_fixtures',
  'sports_standings',
  'country_directories',
  'sync_logs',
  'contact_messages',
  'event_tickets',
  'audit_logs',
  'backup_alerts',
  'provider_health_stats',
  'media_audit_runs',
] as const;

export interface BackupArchive {
  schemaVersion: number;
  platform: 'ONE_JUNUBI';
  createdAt: string;
  createdBy: string;
  recordCount: number;
  tables: Record<string, Record<string, unknown>[]>;
  sha256: string;
}

export function getBackupsDir(): string {
  const dir = path.join(getDataDir(), 'backups');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function computeTablesHash(tables: Record<string, Record<string, unknown>[]>): string {
  const canonical = JSON.stringify(tables);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function buildBackupArchive(db: DatabaseSync, createdBy: string): BackupArchive {
  const tables: Record<string, Record<string, unknown>[]> = {};
  let recordCount = 0;

  for (const table of BACKUP_TABLES) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
    tables[table] = rows;
    recordCount += rows.length;
  }

  const sha256 = computeTablesHash(tables);
  return {
    schemaVersion: 1,
    platform: 'ONE_JUNUBI',
    createdAt: new Date().toISOString(),
    createdBy,
    recordCount,
    tables,
    sha256,
  };
}

export function recordBackupAlert(
  db: DatabaseSync,
  kind: BackupAlertItem['kind'],
  message: string,
): BackupAlertItem {
  const item: BackupAlertItem = {
    id: `bal-${crypto.randomUUID()}`,
    kind,
    message: message.slice(0, 400),
    createdAt: new Date().toISOString(),
    resolved: false,
  };
  try {
    db.prepare(
      'INSERT INTO backup_alerts (id, kind, message, created_at, resolved) VALUES (?, ?, ?, ?, 0)',
    ).run(item.id, item.kind, item.message, item.createdAt);
  } catch {
    // ignore if table absent in isolated tests
  }
  return item;
}

export function listBackupAlerts(db: DatabaseSync): BackupAlertItem[] {
  try {
    const rows = db
      .prepare('SELECT id, kind, message, created_at AS createdAt, resolved FROM backup_alerts ORDER BY created_at DESC LIMIT 30')
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      kind: String(r.kind) as BackupAlertItem['kind'],
      message: String(r.message),
      createdAt: String(r.createdAt),
      resolved: Boolean(r.resolved),
    }));
  } catch {
    return [];
  }
}

export function createBackupSnapshot(
  db: DatabaseSync,
  createdBy: string,
  kind: BackupSnapshotMeta['kind'] = 'manual',
): BackupSnapshotMeta {
  try {
    const archive = buildBackupArchive(db, createdBy);
    const backupsDir = getBackupsDir();
    const safeStamp = archive.createdAt.replace(/[:.]/g, '-');
    const filename = `one-junubi-backup-${safeStamp}.json`;
    const filePath = path.join(backupsDir, filename);

    fs.writeFileSync(filePath, JSON.stringify(archive, null, 2), 'utf8');

    const id = `bkp-${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO backup_logs (id, filename, sha256, record_count, created_by, created_at, kind)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, filename, archive.sha256, archive.recordCount, createdBy, archive.createdAt, kind);

    // Rotate older snapshots beyond latest 25
    const logs = db
      .prepare('SELECT id, filename FROM backup_logs ORDER BY created_at DESC')
      .all() as { id: string; filename: string }[];
    if (logs.length > 25) {
      for (const old of logs.slice(25)) {
        const oldPath = path.resolve(backupsDir, path.basename(old.filename));
        if (oldPath.startsWith(backupsDir + path.sep) && fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
        }
        db.prepare('DELETE FROM backup_logs WHERE id = ?').run(old.id);
      }
    }

    return {
      id,
      filename,
      sha256: archive.sha256,
      recordCount: archive.recordCount,
      createdBy,
      createdAt: archive.createdAt,
      kind,
    };
  } catch (err) {
    recordBackupAlert(db, 'failure', `Snapshot (${kind}) failed: ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}

export function listBackups(db: DatabaseSync): BackupSnapshotMeta[] {
  return db
    .prepare('SELECT id, filename, sha256, record_count AS recordCount, created_by AS createdBy, created_at AS createdAt, kind FROM backup_logs ORDER BY created_at DESC LIMIT 25')
    .all() as unknown as BackupSnapshotMeta[];
}

export function verifyAndRestoreBackup(
  db: DatabaseSync,
  archive: BackupArchive,
  restoredBy: string,
  skipPreBackup = false,
): { restoredRecords: number; preRestoreBackup: BackupSnapshotMeta | null } {
  if (!archive || archive.platform !== 'ONE_JUNUBI' || !archive.tables || typeof archive.sha256 !== 'string') {
    throw new Error('Invalid ONE JUNUBI backup archive format.');
  }
  const computed = computeTablesHash(archive.tables);
  if (computed !== archive.sha256) {
    throw new Error('Backup integrity check failed: SHA-256 mismatch.');
  }

  // Create safety snapshot before overwriting current state
  const preRestoreBackup = skipPreBackup ? null : createBackupSnapshot(db, restoredBy, 'restore');

  let restoredRecords = 0;
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const table of [...BACKUP_TABLES].reverse()) {
      db.exec(`DELETE FROM ${table};`);
    }

    for (const table of BACKUP_TABLES) {
      const rows = archive.tables[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const validColsRows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
      const validCols = new Set(validColsRows.map((c) => c.name));

      for (const row of rows) {
        const keys = Object.keys(row).filter((k) => validCols.has(k));
        if (keys.length === 0) continue;
        const placeholders = keys.map(() => '?').join(', ');
        const stmt = db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`);
        stmt.run(...keys.map((k) => (row[k] as string | number | null) ?? null));
        restoredRecords += 1;
      }
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    db.exec('PRAGMA foreign_keys = ON;');
    throw err;
  }
  db.exec('PRAGMA foreign_keys = ON;');

  return { restoredRecords, preRestoreBackup };
}

export function runDatabaseIntegrityCheck(db: DatabaseSync): IntegrityReport {
  const integrityRow = db.prepare('PRAGMA integrity_check;').get() as Record<string, string>;
  const sqliteIntegrity = Object.values(integrityRow)[0] || 'unknown';

  const countOf = (table: string): number => {
    const r = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number };
    return r.cnt;
  };

  const orphanedComments = (
    db.prepare('SELECT COUNT(*) AS cnt FROM comments WHERE author_id NOT IN (SELECT id FROM users)').get() as { cnt: number }
  ).cnt;
  const orphanedPosts = (
    db.prepare('SELECT COUNT(*) AS cnt FROM posts WHERE author_id NOT IN (SELECT id FROM users)').get() as { cnt: number }
  ).cnt;
  const orphanedRecords = orphanedComments + orphanedPosts;

  let latestBackupValid: boolean | null = null;
  const latest = db
    .prepare('SELECT filename, sha256 FROM backup_logs ORDER BY created_at DESC LIMIT 1')
    .get() as { filename: string; sha256: string } | undefined;

  if (latest) {
    const backupsDir = getBackupsDir();
    const filePath = path.resolve(backupsDir, path.basename(latest.filename));
    if (filePath.startsWith(backupsDir + path.sep) && fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as BackupArchive;
        latestBackupValid = computeTablesHash(parsed.tables) === latest.sha256;
      } catch {
        latestBackupValid = false;
      }
    } else {
      latestBackupValid = false;
    }
  }

  return {
    ok: sqliteIntegrity === 'ok' && orphanedRecords === 0 && latestBackupValid !== false,
    sqliteIntegrity,
    checkedAt: new Date().toISOString(),
    counts: {
      users: countOf('users'),
      mediaItems: countOf('media_items'),
      communityPages: countOf('community_pages'),
      posts: countOf('posts'),
      comments: countOf('comments'),
      follows: countOf('follows'),
      notifications: countOf('notifications'),
      backups: countOf('backup_logs'),
    },
    orphanedRecords,
    latestBackupValid,
  };
}

export function verifyBackupRestoreRoundTrip(
  db: DatabaseSync,
  initTargetSchemas: (memDb: DatabaseSync) => void,
): {
  ok: boolean;
  checkedAt: string;
  archiveSha256: string;
  exportedRecords: number;
  restoredRecords: number;
  tableCounts: Record<string, { source: number; restored: number }>;
  error?: string;
} {
  const checkedAt = new Date().toISOString();
  const archive = buildBackupArchive(db, 'integrity-verifier');
  const memDb = new SqliteDatabaseSync(':memory:');
  try {
    initTargetSchemas(memDb);
    const { restoredRecords } = verifyAndRestoreBackup(memDb, archive, 'integrity-verifier', true);
    const tableCounts: Record<string, { source: number; restored: number }> = {};
    let allMatch = true;
    for (const table of BACKUP_TABLES) {
      const sourceCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt;
      const restoredCount = (memDb.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt;
      tableCounts[table] = { source: sourceCount, restored: restoredCount };
      if (sourceCount !== restoredCount) {
        allMatch = false;
      }
    }
    return {
      ok: allMatch && restoredRecords === archive.recordCount,
      checkedAt,
      archiveSha256: archive.sha256,
      exportedRecords: archive.recordCount,
      restoredRecords,
      tableCounts,
    };
  } catch (err) {
    return {
      ok: false,
      checkedAt,
      archiveSha256: archive.sha256,
      exportedRecords: archive.recordCount,
      restoredRecords: 0,
      tableCounts: {},
      error: err instanceof Error ? err.message : 'Round-trip verification failed',
    };
  } finally {
    memDb.close();
  }
}

export function encryptBackupArchive(archive: BackupArchive, passphrase: string): EncryptedBackupEnvelope {
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Backup encryption passphrase must be at least 8 characters long.');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const plaintext = Buffer.from(JSON.stringify(archive), 'utf8');
  const plainSha256 = crypto.createHash('sha256').update(plaintext).digest('hex');

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    format: 'ONE_JUNUBI_ENC_V1',
    algorithm: 'aes-256-gcm',
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: encrypted.toString('base64'),
    plainSha256,
    createdAt: archive.createdAt,
    createdBy: archive.createdBy,
    recordCount: archive.recordCount,
  };
}

export function decryptBackupArchive(envelope: EncryptedBackupEnvelope, passphrase: string): BackupArchive {
  if (!envelope || envelope.format !== 'ONE_JUNUBI_ENC_V1' || envelope.algorithm !== 'aes-256-gcm') {
    throw new Error('Unsupported encrypted backup format.');
  }
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Decryption passphrase must be at least 8 characters long.');
  }
  const salt = Buffer.from(envelope.salt, 'hex');
  const iv = Buffer.from(envelope.iv, 'hex');
  const authTag = Buffer.from(envelope.authTag, 'hex');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const key = crypto.scryptSync(passphrase, salt, 32);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  const actualSha = crypto.createHash('sha256').update(decrypted).digest('hex');
  if (actualSha !== envelope.plainSha256) {
    throw new Error('Encrypted backup integrity check failed.');
  }
  return JSON.parse(decrypted.toString('utf8')) as BackupArchive;
}

export function buildOfflineRecoveryPack(db: DatabaseSync, createdBy: string): {
  packType: 'ONE_JUNUBI_OFFLINE_PACK_V1';
  generatedAt: string;
  company: string;
  instructions: string[];
  excludedSensitiveTables: string[];
  uploadedAssetManifest: string[];
  archive: BackupArchive;
} {
  const archive = buildBackupArchive(db, createdBy);
  const uploadsDir = path.join(getDataDir(), 'uploads');
  let uploadedAssetManifest: string[] = [];
  if (fs.existsSync(uploadsDir)) {
    uploadedAssetManifest = fs.readdirSync(uploadsDir).slice(0, 500);
  }
  return {
    packType: 'ONE_JUNUBI_OFFLINE_PACK_V1',
    generatedAt: new Date().toISOString(),
    company: 'ONE JUNUBI — Cairo, Egypt (onejunubi.2020@gmail.com)',
    instructions: [
      '1. Store this JSON bundle in an encrypted offline drive or secure USB archive.',
      '2. Temporary OTP codes, active session secrets, and raw provider API keys are intentionally excluded.',
      '3. Restore via Owner Studio -> Backups -> Restore from JSON or POST /api/owner/backups/restore.',
      '4. Pair with data/uploads/ assets for full local media recovery.',
    ],
    excludedSensitiveTables: ['otp_challenges', 'user_sessions', 'rate_limits', 'provider_secrets'],
    uploadedAssetManifest,
    archive,
  };
}

