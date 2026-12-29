import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

function deriveEncryptionKey(db: DatabaseSync): Buffer {
  const envKey = process.env.SECRETS_ENCRYPTION_KEY?.trim() || process.env.SESSION_SECRET?.trim();
  if (envKey && envKey.length >= 16) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  const row = db.prepare("SELECT value_json FROM kv_settings WHERE key = 'internal_seal_seed'").get() as
    | { value_json: string }
    | undefined;
  let seed = '';
  if (row) {
    try {
      seed = JSON.parse(row.value_json) as string;
    } catch {
      seed = '';
    }
  }
  if (!seed) {
    seed = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO kv_settings (key, value_json, updated_at) VALUES ('internal_seal_seed', ?, ?)
      ON CONFLICT(key) DO NOTHING
    `).run(JSON.stringify(seed), now);
    const reread = db.prepare("SELECT value_json FROM kv_settings WHERE key = 'internal_seal_seed'").get() as
      | { value_json: string }
      | undefined;
    if (reread) {
      try {
        seed = JSON.parse(reread.value_json) as string;
      } catch {
        // keep generated seed
      }
    }
  }
  return crypto.createHash('sha256').update(seed).digest();
}

export function encryptSecretMap(db: DatabaseSync, secrets: Record<string, string>): {
  encryptedPayload: string;
  iv: string;
  authTag: string;
} {
  const key = deriveEncryptionKey(db);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const json = JSON.stringify(secrets);
  const enc = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedPayload: enc.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptSecretMap(
  db: DatabaseSync,
  encryptedPayload: string,
  ivB64: string,
  authTagB64: string,
): Record<string, string> {
  try {
    const key = deriveEncryptionKey(db);
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const dec = Buffer.concat([
      decipher.update(Buffer.from(encryptedPayload, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(dec.toString('utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

export function saveProviderSecrets(
  db: DatabaseSync,
  providerSlug: string,
  secrets: Record<string, string>,
  updatedBy: string,
): void {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(secrets)) {
    if (typeof v === 'string' && v.trim()) {
      clean[k.trim()] = v.trim();
    }
  }
  const sealed = encryptSecretMap(db, clean);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO provider_secrets (provider_slug, encrypted_payload, iv, auth_tag, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider_slug) DO UPDATE SET
      encrypted_payload = excluded.encrypted_payload,
      iv = excluded.iv,
      auth_tag = excluded.auth_tag,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
  `).run(providerSlug, sealed.encryptedPayload, sealed.iv, sealed.authTag, now, updatedBy);
}

export function deleteProviderSecrets(db: DatabaseSync, providerSlug: string): void {
  db.prepare('DELETE FROM provider_secrets WHERE provider_slug = ?').run(providerSlug);
}

export function getResolvedProviderKey(
  db: DatabaseSync,
  providerSlug: string,
  envVarName: string,
): string {
  const fromEnv = process.env[envVarName]?.trim();
  if (fromEnv) return fromEnv;
  const row = db
    .prepare('SELECT encrypted_payload, iv, auth_tag FROM provider_secrets WHERE provider_slug = ?')
    .get(providerSlug) as { encrypted_payload: string; iv: string; auth_tag: string } | undefined;
  if (!row) return '';
  const map = decryptSecretMap(db, row.encrypted_payload, row.iv, row.auth_tag);
  return map[envVarName]?.trim() || '';
}

export function maskSecretValue(value: string): string {
  if (!value) return '';
  if (value.length <= 4) return '••••';
  return `••••${value.slice(-4)}`;
}
