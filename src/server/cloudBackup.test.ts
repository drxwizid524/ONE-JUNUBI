import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import {
  getCloudBackupStatus,
  listCloudBackups,
  uploadEncryptedCloudBackup,
  verifyRemoteCloudRestore,
  type CloudBackupConfig,
} from './cloudBackup.ts';
import { initSchema } from './db.ts';
import { initUniverseSchema } from './universeSeed.ts';

function initAllSchemas(db: DatabaseSync): void {
  initSchema(db);
  initUniverseSchema(db);
}

describe('S3-Compatible Encrypted Cloud Backup Engine (Isolated Loopback Test)', () => {
  it('signs requests with AWS4-HMAC-SHA256, uploads encrypted .ojenc, enforces retention, restores remotely, and rejects tampering', async () => {
    const store = new Map<string, { body: Buffer; lastModified: string }>();
    const authHeadersSeen: string[] = [];

    const mockS3 = http.createServer(async (req, res) => {
      const auth = String(req.headers.authorization || '');
      authHeadersSeen.push(auth);
      if (!auth.startsWith('AWS4-HMAC-SHA256 Credential=')) {
        res.writeHead(403).end('Missing AWS4 signature');
        return;
      }

      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const key = decodeURIComponent(url.pathname.replace(/^\/test-bucket\/?/, ''));

      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        for await (const ch of req) chunks.push(Buffer.from(ch));
        const body = Buffer.concat(chunks);
        store.set(key, { body, lastModified: new Date().toISOString() });
        res.writeHead(200, { ETag: `"${crypto.createHash('md5').update(body).digest('hex')}"` }).end();
        return;
      }

      if (req.method === 'GET' && url.searchParams.get('list-type') === '2') {
        const prefix = url.searchParams.get('prefix') || '';
        const entries = [...store.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .map(
            ([k, v]) =>
              `<Contents><Key>${k}</Key><LastModified>${v.lastModified}</LastModified><Size>${v.body.length}</Size></Contents>`,
          )
          .join('');
        res.writeHead(200, { 'Content-Type': 'application/xml' });
        res.end(`<ListBucketResult>${entries}</ListBucketResult>`);
        return;
      }

      if (req.method === 'GET') {
        const obj = store.get(key);
        if (!obj) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(obj.body);
        return;
      }

      if (req.method === 'DELETE') {
        store.delete(key);
        res.writeHead(204).end();
        return;
      }

      res.writeHead(405).end();
    });

    await new Promise<void>((resolve) => mockS3.listen(0, '127.0.0.1', () => resolve()));
    const port = (mockS3.address() as AddressInfo).port;
    const config: CloudBackupConfig = {
      endpoint: `http://127.0.0.1:${port}`,
      bucket: 'test-bucket',
      region: 'auto',
      prefix: 'one-junubi-backups/',
      accessKeyId: 'test-access-key',
      secretAccessKey: 'test-secret-key',
      encryptionKey: crypto.randomBytes(18).toString('base64url'),
      retentionCount: 2,
    };

    const db = new DatabaseSync(':memory:');
    initAllSchemas(db);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO universe_items (
        id, external_id, dedup_hash, domain, media_type, content_format,
        genres_json, title, title_ar, summary, region, country, source_provider,
        source_url, playback_url, playback_kind, is_playable, is_live,
        stream_health, audit_status, is_approved, is_active, published_at, created_at, updated_at
      ) VALUES (?, ?, ?, 'tv', 'TV', 'broadcast', '["News"]', ?, ?, 'Test live channel', 'africa', 'South Sudan', 'manual', 'https://example.com', 'https://example.com/live.m3u8', 'hls', 1, 1, 'verified', 'VERIFIED_WORKING', 1, 1, ?, ?, ?)
    `).run('uni-cloud-test-1', 'ct-1', 'tv::cloud-test::example.com', 'Nile Cloud TV', 'قناة النيل', now, now, now);

    try {
      // Unconfigured status honesty check
      const statusBefore = getCloudBackupStatus(db);
      assert.equal(statusBefore.configured, false);
      assert.ok(statusBefore.missingEnvVars.includes('CLOUD_BACKUP_BUCKET'));

      // Upload 3 encrypted snapshots and confirm retention prunes to 2
      await uploadEncryptedCloudBackup(db, 'test-owner', config);
      await new Promise((r) => setTimeout(r, 15));
      await uploadEncryptedCloudBackup(db, 'test-owner', config);
      await new Promise((r) => setTimeout(r, 15));
      const third = await uploadEncryptedCloudBackup(db, 'test-owner', config);

      assert.ok(third.key.endsWith('.ojenc'));
      const listed = await listCloudBackups(config);
      assert.equal(listed.length, 2, 'Retention policy must prune oldest object beyond retentionCount=2');
      assert.ok(authHeadersSeen.length > 0 && authHeadersSeen.every((h) => h.startsWith('AWS4-HMAC-SHA256')));

      // Verify remote download -> decrypt -> in-memory restore parity
      const restoreOk = await verifyRemoteCloudRestore(db, initAllSchemas, {
        objectKey: third.key,
        overrideConfig: config,
      });
      assert.equal(restoreOk.ok, true);
      assert.equal(restoreOk.exportedRecords, restoreOk.restoredRecords);
      assert.equal(restoreOk.tableCounts.universe_items.restored, 1);

      // Tamper with remote object and confirm restore fails loudly + records failure alert
      const existing = store.get(third.key)!;
      const parsed = JSON.parse(existing.body.toString('utf8')) as { ciphertext: string };
      const buf = Buffer.from(parsed.ciphertext, 'base64');
      buf[0] ^= 0xff;
      parsed.ciphertext = buf.toString('base64');
      store.set(third.key, { body: Buffer.from(JSON.stringify(parsed), 'utf8'), lastModified: existing.lastModified });

      const restoreTampered = await verifyRemoteCloudRestore(db, initAllSchemas, {
        objectKey: third.key,
        overrideConfig: config,
      });
      assert.equal(restoreTampered.ok, false);
      const alertCount = (db.prepare("SELECT COUNT(*) AS cnt FROM backup_alerts WHERE kind = 'failure'").get() as { cnt: number }).cnt;
      assert.ok(alertCount >= 1, 'Tampered remote restore must log a failure alert');
    } finally {
      db.close();
      mockS3.close();
    }
  });
});
