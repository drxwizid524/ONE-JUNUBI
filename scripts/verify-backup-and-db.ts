/**
 * Automated verification script for ONE JUNUBI:
 * - Initializes SQLite schema safely (non-destructive)
 * - Runs SQLite PRAGMA integrity_check
 * - Runs live in-memory backup export & restore round-trip across all BACKUP_TABLES
 * - Verifies AES-256-GCM encrypted backup encrypt -> decrypt parity using an ephemeral key
 * - Generates an offline recovery pack manifest check
 *
 * Safe to run in CI or locally; never deletes or modifies production data.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildBackupArchive,
  buildOfflineRecoveryPack,
  decryptBackupArchive,
  encryptBackupArchive,
  runDatabaseIntegrityCheck,
  verifyBackupRestoreRoundTrip,
} from '../src/server/backups.ts';
import { initSchema } from '../src/server/db.ts';
import { initUniverseSchema } from '../src/server/universeSeed.ts';

function initAllSchemas(target: DatabaseSync): void {
  initSchema(target);
  initUniverseSchema(target);
}

const existingDbPath = path.resolve(process.cwd(), 'data', 'one_junubi.db');
let db: DatabaseSync;
let usingTemp = false;
let tempDir = '';

if (fs.existsSync(existingDbPath)) {
  db = new DatabaseSync(existingDbPath, { readOnly: true });
} else {
  usingTemp = true;
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oj-ci-verify-'));
  db = new DatabaseSync(path.join(tempDir, 'ci.db'));
  initAllSchemas(db);
}
db.exec('PRAGMA busy_timeout = 5000;');

try {
  const integrity = runDatabaseIntegrityCheck(db);
  assert.equal(integrity.sqliteIntegrity, 'ok', `SQLite integrity failed: ${integrity.sqliteIntegrity}`);
  assert.equal(integrity.orphanedRecords, 0, `Orphaned records found: ${integrity.orphanedRecords}`);

  const roundTrip = verifyBackupRestoreRoundTrip(db, initAllSchemas);
  assert.equal(roundTrip.ok, true, `Backup round-trip failed: ${roundTrip.error || 'count mismatch'}`);
  assert.equal(roundTrip.exportedRecords, roundTrip.restoredRecords, 'Exported and restored record counts differ');

  // Verify AES-256-GCM encryption/decryption round-trip with ephemeral key (no hardcoded secret)
  const archive = buildBackupArchive(db, 'ci-verifier');
  const ephemeralPassphrase = crypto.randomBytes(18).toString('base64url');
  const envelope = encryptBackupArchive(archive, ephemeralPassphrase);
  const decrypted = decryptBackupArchive(envelope, ephemeralPassphrase);
  assert.equal(decrypted.sha256, archive.sha256, 'Decrypted archive SHA-256 mismatch');

  const offlinePack = buildOfflineRecoveryPack(db, 'ci-verifier');
  assert.equal(offlinePack.packType, 'ONE_JUNUBI_OFFLINE_PACK_V1');

  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: usingTemp ? 'ephemeral-ci-db' : 'production-db-readonly',
        sqliteIntegrity: integrity.sqliteIntegrity,
        orphanedRecords: integrity.orphanedRecords,
        exportedRecords: roundTrip.exportedRecords,
        restoredRecords: roundTrip.restoredRecords,
        sha256: roundTrip.archiveSha256,
        encryptedRoundTrip: 'verified',
        offlinePackType: offlinePack.packType,
      },
      null,
      2,
    ),
  );
} finally {
  db.close();
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
