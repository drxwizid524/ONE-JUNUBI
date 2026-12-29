import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { getAppliedMigrations, initSchema } from './db.ts';
import { initUniverseSchema } from './universeSeed.ts';

describe('Continuous Release & Shared Schema Migrations', () => {
  it('records baseline schema_migrations idempotently without losing existing rows', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');

    initSchema(db);
    initUniverseSchema(db);

    // Seed a synthetic existing user account to verify repeated initSchema never deletes accounts
    db.prepare(`
      INSERT INTO users (
        id, email, username, display_name, password_hash, password_salt, recovery_hash, role, created_at
      ) VALUES ('usr-keep-1', 'owner-test@example.com', 'ownertest', 'Owner Test', 'hash', 'salt', 'rec', 'owner', '2026-12-29T00:00:00Z')
    `).run();

    // Run initSchema again (simulates subsequent server restart / rolling deploy)
    initSchema(db);

    const migrations = getAppliedMigrations(db);
    assert.ok(migrations.length >= 6, 'Expected at least 6 baseline migrations recorded');
    const ids = migrations.map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length, 'Migration IDs must remain strictly unique');
    assert.ok(ids.includes('001_core_schema'));
    assert.ok(ids.includes('003_comments_parent_id'));
    assert.ok(ids.includes('004_view_history_duration_seconds'));
    assert.ok(ids.includes('006_schema_migrations_tracking'));

    // Existing account must remain completely untouched
    const userCount = (db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number }).cnt;
    assert.equal(userCount, 1);

    db.close();
  });

  it('upgrades a legacy database lacking schema_migrations cleanly', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        username TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        recovery_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL
      );
      INSERT INTO users VALUES ('u1', 'legacy@example.com', 'legacy', 'Legacy', 'h', 's', 'r', 'user', '2026-01-01T00:00:00Z');
    `);

    initSchema(db);
    const migrations = getAppliedMigrations(db);
    assert.ok(migrations.length >= 6);

    const legacy = db.prepare('SELECT email FROM users WHERE id = ?').get('u1') as { email: string } | undefined;
    assert.equal(legacy?.email, 'legacy@example.com');
    db.close();
  });

  it('includes bilingual Privacy Policy, Terms, valid store metadata, icons, and signing-key .gitignore rules', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    const privacy = fs.readFileSync(path.join(root, 'public/privacy.html'), 'utf8');
    assert.ok(privacy.includes('Privacy Policy') && privacy.includes('سياسة الخصوصية'));
    assert.ok(privacy.includes('onejunubi.2020@gmail.com'));

    const terms = fs.readFileSync(path.join(root, 'public/terms.html'), 'utf8');
    assert.ok(terms.includes('Terms of Service') && terms.includes('شروط الاستخدام'));
    assert.ok(terms.includes('onejunubi.2020@gmail.com'));

    const meta = JSON.parse(fs.readFileSync(path.join(root, 'store-release/store-metadata.json'), 'utf8')) as {
      appIdentity: { packageId: string; version: string };
      icons: Record<string, string>;
      productClassification: { target: string; type: string }[];
    };
    assert.equal(meta.appIdentity.packageId, 'com.onejunubi.world');
    assert.equal(meta.appIdentity.version, '1.0.0');
    for (const relIcon of Object.values(meta.icons)) {
      assert.ok(fs.existsSync(path.join(root, 'public', relIcon.replace(/^\//, ''))), `Missing icon ${relIcon}`);
    }
    const pwaEntry = meta.productClassification.find((p) => p.target.includes('Web'));
    assert.ok(pwaEntry?.type.includes('PWA'), 'Web build must be honestly labeled as PWA');

    const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    for (const pattern of ['*.jks', '*.keystore', '*.p12', '*.mobileprovision', '.env*']) {
      assert.ok(gitignore.includes(pattern), `.gitignore must block ${pattern}`);
    }
  });
});
