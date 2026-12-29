import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { buildBackupArchive, verifyAndRestoreBackup } from './backups.ts';
import { initSchema } from './db.ts';
import { initUniverseSchema } from './universeSeed.ts';

test('nested comment replies migration preserves existing top-level comments and round-trips through backups', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oj-replies-'));
  try {
    // 1. Create a legacy database containing a comments table WITHOUT parent_id
    const dbPath = path.join(tmpDir, 'one_junubi.db');
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        avatar_url TEXT DEFAULT '',
        bio TEXT DEFAULT '',
        country TEXT DEFAULT 'South Sudan',
        language TEXT DEFAULT 'en',
        is_private INTEGER NOT NULL DEFAULT 0,
        is_banned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE comments (
        id TEXT PRIMARY KEY,
        post_id TEXT,
        media_id TEXT,
        author_id TEXT NOT NULL,
        content TEXT NOT NULL,
        is_hidden INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);
    const now = '2026-12-29T08:00:00.000Z';
    db.prepare(
      'INSERT INTO users (id, email, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('u-1', 'viewer1@example.com', 'viewer1', 'Viewer One', 'hash', 'user', now);
    db.prepare(
      'INSERT INTO comments (id, post_id, media_id, author_id, content, is_hidden, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    ).run('cmt-legacy-1', 'post-1', null, 'u-1', 'Existing top-level comment', now);

    // 2. Run real initSchema + initUniverseSchema migration (non-destructive)
    initSchema(db);
    initUniverseSchema(db);

    const cols = db.prepare('PRAGMA table_info(comments)').all() as { name: string }[];
    assert.equal(cols.some((c) => c.name === 'parent_id'), true);

    const legacyRow = db
      .prepare('SELECT id, content, parent_id FROM comments WHERE id = ?')
      .get('cmt-legacy-1') as { id: string; content: string; parent_id: string | null };
    assert.equal(legacyRow.content, 'Existing top-level comment');
    assert.equal(legacyRow.parent_id, null);

    // 3. Insert a nested reply and a reply-to-reply
    db.prepare(
      'INSERT INTO comments (id, post_id, media_id, parent_id, author_id, content, is_hidden, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    ).run('cmt-reply-1', 'post-1', null, 'cmt-legacy-1', 'u-1', 'First nested reply', '2026-12-29T08:01:00.000Z');
    db.prepare(
      'INSERT INTO comments (id, post_id, media_id, parent_id, author_id, content, is_hidden, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    ).run('cmt-reply-2', 'post-1', null, 'cmt-reply-1', 'u-1', 'Second-level reply', '2026-12-29T08:02:00.000Z');

    // 4. Verify backup/restore preserves parent_id relationships intact
    const archive = buildBackupArchive(db, 'test-suite');
    db.prepare('DELETE FROM comments').run();
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM comments').get() as { c: number }).c, 0);

    const restoredMeta = verifyAndRestoreBackup(db, archive, 'test-suite', true);
    assert.equal(restoredMeta.restoredRecords, archive.recordCount);

    const restored = db
      .prepare('SELECT id, parent_id, content FROM comments ORDER BY created_at ASC')
      .all() as { id: string; parent_id: string | null; content: string }[];
    assert.equal(restored.length, 3);
    assert.equal(restored[0].parent_id, null);
    assert.equal(restored[1].parent_id, 'cmt-legacy-1');
    assert.equal(restored[2].parent_id, 'cmt-reply-1');

    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
