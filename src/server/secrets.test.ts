import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { getResolvedProviderKey, maskSecretValue, saveProviderSecrets } from './secrets.ts';

test('provider secrets encrypt and decrypt cleanly via AES-256-GCM without exposing plaintext', () => {
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(`
    CREATE TABLE kv_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE provider_secrets (
      provider_slug TEXT PRIMARY KEY,
      encrypted_payload TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );
  `);

  saveProviderSecrets(memDb, 'tmdb', { TMDB_API_KEY: 'test_tmdb_key_9981' }, 'owner-1');
  const raw = memDb.prepare('SELECT encrypted_payload FROM provider_secrets WHERE provider_slug = ?').get('tmdb') as {
    encrypted_payload: string;
  };
  assert.equal(raw.encrypted_payload.includes('test_tmdb_key_9981'), false);

  const resolved = getResolvedProviderKey(memDb, 'tmdb', 'TMDB_API_KEY');
  assert.equal(resolved, 'test_tmdb_key_9981');
  assert.equal(maskSecretValue(resolved), '••••9981');
});
