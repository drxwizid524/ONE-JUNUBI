import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  BACKUP_TABLES,
  buildBackupArchive,
  buildOfflineRecoveryPack,
  decryptBackupArchive,
  encryptBackupArchive,
  verifyAndRestoreBackup,
  verifyBackupRestoreRoundTrip,
} from './backups.ts';
import { initSchema } from './db.ts';
import { registerUniverseRoutes } from './universeRoutes.ts';
import { initUniverseSchema } from './universeSeed.ts';

function initAllSchemas(db: DatabaseSync): void {
  initSchema(db);
  initUniverseSchema(db);
}

function makeSeededTempDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  initAllSchemas(db);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO universe_items (
      id, external_id, dedup_hash, domain, media_type, content_format,
      genres_json, title, title_ar, summary, region, country, source_provider,
      source_url, playback_url, playback_kind, is_playable, is_live,
      stream_health, audit_status, is_approved, is_active, published_at, created_at, updated_at
    ) VALUES (?, ?, ?, 'series', 'SERIES', 'directory_only', '["Drama"]', ?, ?, 'Test series', 'africa', 'South Sudan', 'manual', 'https://example.com/series', '', 'external', 0, 0, 'unknown', 'OFFICIAL_WEBSITE_AVAILABLE', 1, 1, ?, ?, ?)
  `).run('uni-test-series-1', 'manual-s1', 'series::test::example.com', 'Test Nile Series', 'مسلسل النيل', now, now, now);
  return db;
}

describe('4-Layer Backup, Encryption & Secret Hygiene Verification', () => {
  it('Layer A & B: builds local snapshot archive with valid SHA-256 and offline recovery pack excluding sensitive tables', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oj-bkp-test-'));
    const db = makeSeededTempDb();
    try {
      const archive = buildBackupArchive(db, 'test-owner');
      assert.equal(archive.platform, 'ONE_JUNUBI');
      assert.ok(archive.recordCount >= 1);
      assert.match(archive.sha256, /^[a-f0-9]{64}$/);
      const computedSha = crypto
        .createHash('sha256')
        .update(JSON.stringify(archive.tables))
        .digest('hex');
      assert.equal(computedSha, archive.sha256);

      const writtenPath = path.join(tmpDir, 'local-snapshot-test.json');
      fs.writeFileSync(writtenPath, JSON.stringify(archive), 'utf8');
      assert.ok(fs.existsSync(writtenPath), 'Snapshot JSON must exist in isolated backup directory');
      const reloaded = JSON.parse(fs.readFileSync(writtenPath, 'utf8')) as typeof archive;
      assert.equal(reloaded.sha256, archive.sha256);

      const offlinePack = buildOfflineRecoveryPack(db, 'test-owner');
      assert.equal(offlinePack.packType, 'ONE_JUNUBI_OFFLINE_PACK_V1');
      assert.ok(offlinePack.instructions.length >= 4);
      assert.deepEqual(offlinePack.excludedSensitiveTables, [
        'otp_challenges',
        'user_sessions',
        'rate_limits',
        'provider_secrets',
      ]);
      for (const secretTable of offlinePack.excludedSensitiveTables) {
        assert.equal(
          secretTable in offlinePack.archive.tables,
          false,
          `Sensitive table ${secretTable} must never be exported in offline pack`,
        );
      }
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Layer C: AES-256-GCM encrypted backup restores with full parity and rejects wrong key or tampering', () => {
    const sourceDb = makeSeededTempDb();
    const targetDb = new DatabaseSync(':memory:');
    initAllSchemas(targetDb);
    try {
      const archive = buildBackupArchive(sourceDb, 'test-owner');
      const passphrase = crypto.randomBytes(18).toString('base64url');
      const wrongPassphrase = crypto.randomBytes(18).toString('base64url');
      const envelope = encryptBackupArchive(archive, passphrase);

      assert.equal(envelope.format, 'ONE_JUNUBI_ENC_V1');
      assert.equal(envelope.algorithm, 'aes-256-gcm');

      // Wrong passphrase must fail
      assert.throws(() => decryptBackupArchive(envelope, wrongPassphrase));

      // Tampered ciphertext must fail authentication tag check
      const rawCipher = Buffer.from(envelope.ciphertext, 'base64');
      rawCipher[0] = rawCipher[0] ^ 0xff;
      assert.throws(() =>
        decryptBackupArchive({ ...envelope, ciphertext: rawCipher.toString('base64') }, passphrase),
      );

      // Valid decryption + full restore parity across all BACKUP_TABLES
      const decrypted = decryptBackupArchive(envelope, passphrase);
      assert.equal(decrypted.sha256, archive.sha256);
      const restored = verifyAndRestoreBackup(targetDb, decrypted, 'test-owner', true);
      assert.equal(restored.restoredRecords, archive.recordCount);

      for (const table of BACKUP_TABLES) {
        const s = (sourceDb.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt;
        const r = (targetDb.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt;
        assert.equal(r, s, `Table parity mismatch for ${table}`);
      }

      const rt = verifyBackupRestoreRoundTrip(sourceDb, initAllSchemas);
      assert.equal(rt.ok, true);
    } finally {
      sourceDb.close();
      targetDb.close();
    }
  });

  it('Layer D: GitHub workflows and .gitignore secret-hygiene rules are intact', () => {
    const root = process.cwd();
    const ciPath = path.join(root, '.github', 'workflows', 'ci-and-verify.yml');
    const auditPath = path.join(root, '.github', 'workflows', 'scheduled-health-audit.yml');
    const gitignorePath = path.join(root, '.gitignore');

    assert.ok(fs.existsSync(ciPath), 'CI workflow must exist');
    assert.ok(fs.existsSync(auditPath), 'Scheduled health audit workflow must exist');
    const ci = fs.readFileSync(ciPath, 'utf8');
    assert.ok(ci.includes('Secret hygiene check'));
    assert.ok(ci.includes('scripts/verify-backup-and-db.ts'));

    const gi = fs.readFileSync(gitignorePath, 'utf8');
    assert.ok(gi.includes('.env'), '.gitignore must exclude .env files');
    assert.ok(gi.includes('data/'), '.gitignore must exclude runtime data directory');
  });
});

describe('Series Episode CRUD & Role-Based Authorization', () => {
  it('enforces RBAC and full POST -> GET -> PATCH -> 409 -> DELETE -> 404 lifecycle', async () => {
    const db = makeSeededTempDb();
    const app = express();
    app.use(express.json());

    const makeRoleGuard = (allowed: string[]) => (req: Request, res: Response, next: NextFunction) => {
      const role = String(req.headers['x-test-role'] || '');
      if (!role) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!allowed.includes(role)) {
        res.status(403).json({ error: 'Insufficient permissions.' });
        return;
      }
      next();
    };

    registerUniverseRoutes(app, db, {
      requireAuth: makeRoleGuard(['user', 'moderator', 'editor', 'admin', 'owner']),
      requireOwner: makeRoleGuard(['owner']),
      requireAdminOrOwner: makeRoleGuard(['owner', 'admin']),
      requireEditorOrAbove: makeRoleGuard(['owner', 'admin', 'editor']),
      requireOwnerOrModerator: makeRoleGuard(['owner', 'admin', 'editor', 'moderator']),
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      // Guest -> 401
      const unauth = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ seasonNumber: 1, episodeNumber: 1, title: 'Pilot' }),
      });
      assert.equal(unauth.status, 401);

      // Regular user & moderator -> 403
      for (const deniedRole of ['user', 'moderator']) {
        const denied = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-test-role': deniedRole },
          body: JSON.stringify({ seasonNumber: 1, episodeNumber: 1, title: 'Pilot' }),
        });
        assert.equal(denied.status, 403, `${deniedRole} must be denied episode creation`);
      }

      // Unsafe javascript: URL -> 400
      const unsafe = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({
          seasonNumber: 1,
          episodeNumber: 1,
          title: 'Bad URL Ep',
          streamOrSourceUrl: 'javascript:alert(1)',
        }),
      });
      assert.equal(unsafe.status, 400);

      // Editor creates Episode 1 & Episode 2 -> 201
      const c1 = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({
          seasonNumber: 1,
          episodeNumber: 1,
          title: 'Episode One',
          runtimeMinutes: 42,
          streamOrSourceUrl: 'https://example.com/ep1.mp4',
        }),
      });
      assert.equal(c1.status, 201);
      const { id: ep1Id } = (await c1.json()) as { id: string };

      const c2 = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-role': 'owner' },
        body: JSON.stringify({
          seasonNumber: 1,
          episodeNumber: 2,
          title: 'Episode Two',
          streamOrSourceUrl: 'https://example.com/ep2.m3u8',
        }),
      });
      assert.equal(c2.status, 201);

      // PATCH Episode 1 title & runtime -> 200
      const patchOk = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes/${ep1Id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({ title: 'Episode One (Director Cut)', runtimeMinutes: 48 }),
      });
      assert.equal(patchOk.status, 200);

      // PATCH conflicting season/episode number -> 409
      const patchConflict = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes/${ep1Id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({ seasonNumber: 1, episodeNumber: 2 }),
      });
      assert.equal(patchConflict.status, 409);

      // GET reflects edited Episode 1
      const listRes = await fetch(`${baseUrl}/api/universe/series/uni-test-series-1/episodes`);
      assert.equal(listRes.status, 200);
      const listed = (await listRes.json()) as { episodes: Array<{ id: string; title: string; runtimeMinutes: number }> };
      const found = listed.episodes.find((e) => e.id === ep1Id);
      assert.equal(found?.title, 'Episode One (Director Cut)');
      assert.equal(found?.runtimeMinutes, 48);

      // Owner-only verify-restore rejects editor/moderator -> 403, allows owner -> 200
      const editorRestore = await fetch(`${baseUrl}/api/owner/backups/verify-restore`, {
        method: 'POST',
        headers: { 'x-test-role': 'editor' },
      });
      assert.equal(editorRestore.status, 403);
      const ownerRestore = await fetch(`${baseUrl}/api/owner/backups/verify-restore`, {
        method: 'POST',
        headers: { 'x-test-role': 'owner' },
      });
      assert.equal(ownerRestore.status, 200);
      const rtBody = (await ownerRestore.json()) as { ok: boolean; exportedRecords: number; restoredRecords: number };
      assert.equal(rtBody.ok, true);
      assert.equal(rtBody.exportedRecords, rtBody.restoredRecords);

      // DELETE Episode 1 -> 200, second DELETE -> 404
      const del1 = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes/${ep1Id}`, {
        method: 'DELETE',
        headers: { 'x-test-role': 'editor' },
      });
      assert.equal(del1.status, 200);
      const del2 = await fetch(`${baseUrl}/api/owner/series/uni-test-series-1/episodes/${ep1Id}`, {
        method: 'DELETE',
        headers: { 'x-test-role': 'editor' },
      });
      assert.equal(del2.status, 404);

      // Verify Owner Studio CRUD persistence for countries, artists, company social posts, and event tickets
      const countryRes = await fetch(`${baseUrl}/api/owner/countries`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({ code: 'ZZ', nameEn: 'Test Country', nameAr: 'دولة اختبار', region: 'africa' }),
      });
      assert.equal(countryRes.status, 200);
      const countryRow = db.prepare('SELECT name_en FROM country_directories WHERE code = ?').get('ZZ') as
        | { name_en: string }
        | undefined;
      assert.equal(countryRow?.name_en, 'Test Country');

      const artistRes = await fetch(`${baseUrl}/api/owner/artists`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({
          name: 'Test Junubi Artist',
          country: 'South Sudan',
          region: 'south_sudan',
          genre: 'Afrobeat',
        }),
      });
      assert.equal(artistRes.status, 201);
      const { id: artistId } = (await artistRes.json()) as { id: string };
      assert.ok(db.prepare('SELECT id FROM artists WHERE id = ?').get(artistId));
      const delArtist = await fetch(`${baseUrl}/api/owner/artists/${artistId}`, {
        method: 'DELETE',
        headers: { 'x-test-role': 'editor' },
      });
      assert.equal(delArtist.status, 200);
      assert.equal(db.prepare('SELECT id FROM artists WHERE id = ?').get(artistId), undefined);

      const postRes = await fetch(`${baseUrl}/api/owner/company-social/posts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({ platform: 'youtube', title: 'Test Official Post', caption: 'Verified DB write' }),
      });
      assert.equal(postRes.status, 201);
      const { id: postId } = (await postRes.json()) as { id: string };
      assert.ok(db.prepare('SELECT id FROM company_social_posts WHERE id = ?').get(postId));
      const delPost = await fetch(`${baseUrl}/api/owner/company-social/posts/${postId}`, {
        method: 'DELETE',
        headers: { 'x-test-role': 'editor' },
      });
      assert.equal(delPost.status, 200);
      assert.equal(db.prepare('SELECT id FROM company_social_posts WHERE id = ?').get(postId), undefined);

      const ticketRes = await fetch(`${baseUrl}/api/owner/events/tickets`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({
          eventTitle: 'Test Juba Concert',
          venue: 'Freedom Hall',
          country: 'South Sudan',
          eventDate: '2027-01-15',
        }),
      });
      assert.equal(ticketRes.status, 201);
      const { id: ticketId } = (await ticketRes.json()) as { id: string };
      assert.ok(db.prepare('SELECT id FROM event_tickets WHERE id = ?').get(ticketId));

      // Verify Owner Studio media item create/update/delete enforces live SQLite writes
      const uniRes = await fetch(`${baseUrl}/api/owner/universe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-role': 'editor' },
        body: JSON.stringify({
          domain: 'movie',
          title: 'Test Trailer Item',
          country: 'United States',
          region: 'north_america',
          sourceUrl: 'https://example.com/trailer',
          playbackUrl: 'https://example.com/trailer.mp4',
          playbackKind: 'mp4',
        }),
      });
      assert.equal(uniRes.status, 201);
      const { id: uniId } = (await uniRes.json()) as { id: string };
      assert.ok(db.prepare('SELECT id FROM universe_items WHERE id = ?').get(uniId));
      const delUni = await fetch(`${baseUrl}/api/owner/universe/${uniId}`, {
        method: 'DELETE',
        headers: { 'x-test-role': 'editor' },
      });
      assert.equal(delUni.status, 200);
      assert.equal(db.prepare('SELECT id FROM universe_items WHERE id = ?').get(uniId), undefined);
    } finally {
      server.close();
      db.close();
    }
  });
});
