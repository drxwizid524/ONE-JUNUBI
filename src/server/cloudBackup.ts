/**
 * S3-compatible encrypted off-site cloud backup engine (zero external deps).
 * Supports AWS S3, Cloudflare R2, Backblaze B2, MinIO, Wasabi, and DigitalOcean Spaces
 * using standard AWS Signature V4 (AWS4-HMAC-SHA256).
 *
 * All credentials are read strictly from server-side environment variables.
 * Never logs or returns secret keys.
 */
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { DatabaseSync as SqliteDatabaseSync } from 'node:sqlite';
import type { EncryptedBackupEnvelope } from '../shared/types.ts';
import {
  BACKUP_TABLES,
  buildBackupArchive,
  decryptBackupArchive,
  encryptBackupArchive,
  recordBackupAlert,
  verifyAndRestoreBackup,
} from './backups.ts';

export interface CloudBackupConfig {
  endpoint: string;
  bucket: string;
  region: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  encryptionKey: string;
  retentionCount: number;
}

export interface CloudBackupObject {
  key: string;
  size: number;
  lastModified: string;
}

export interface CloudBackupStatus {
  configured: boolean;
  providerLabel: string;
  bucket: string;
  region: string;
  prefix: string;
  retentionCount: number;
  hasEncryptionKey: boolean;
  missingEnvVars: string[];
  lastUploadAt: string | null;
  lastUploadKey: string | null;
  lastUploadSha256: string | null;
  lastUploadRecords: number | null;
  lastRemoteRestoreTestAt: string | null;
  lastRemoteRestoreOk: boolean | null;
  lastError: string | null;
}

const STATUS_KV_KEY = 'cloud_backup_status_v1';

interface StoredCloudState {
  lastUploadAt: string | null;
  lastUploadKey: string | null;
  lastUploadSha256: string | null;
  lastUploadRecords: number | null;
  lastRemoteRestoreTestAt: string | null;
  lastRemoteRestoreOk: boolean | null;
  lastError: string | null;
}

function readStoredCloudState(db: DatabaseSync): StoredCloudState {
  try {
    const row = db.prepare('SELECT value_json FROM kv_settings WHERE key = ?').get(STATUS_KV_KEY) as
      | { value_json: string }
      | undefined;
    if (row?.value_json) {
      return JSON.parse(row.value_json) as StoredCloudState;
    }
  } catch {
    // ignore missing row or parse issue
  }
  return {
    lastUploadAt: null,
    lastUploadKey: null,
    lastUploadSha256: null,
    lastUploadRecords: null,
    lastRemoteRestoreTestAt: null,
    lastRemoteRestoreOk: null,
    lastError: null,
  };
}

function writeStoredCloudState(db: DatabaseSync, state: StoredCloudState): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO kv_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(STATUS_KV_KEY, JSON.stringify(state), now);
}

export function getCloudBackupConfig(): { config: CloudBackupConfig | null; missingEnvVars: string[] } {
  const endpoint = (process.env.CLOUD_BACKUP_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = (process.env.CLOUD_BACKUP_BUCKET || '').trim();
  const region = (process.env.CLOUD_BACKUP_REGION || 'auto').trim() || 'auto';
  const rawPrefix = (process.env.CLOUD_BACKUP_PREFIX || 'one-junubi-backups/').trim().replace(/^\/+/, '');
  const prefix = rawPrefix ? (rawPrefix.endsWith('/') ? rawPrefix : `${rawPrefix}/`) : '';
  const accessKeyId = (process.env.CLOUD_BACKUP_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.CLOUD_BACKUP_SECRET_ACCESS_KEY || '').trim();
  const encryptionKey = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
  const retentionRaw = Number(process.env.CLOUD_BACKUP_RETENTION_COUNT || 30);
  const retentionCount = Number.isFinite(retentionRaw) && retentionRaw >= 3 ? Math.min(365, Math.floor(retentionRaw)) : 30;

  const missingEnvVars: string[] = [];
  if (!endpoint) missingEnvVars.push('CLOUD_BACKUP_ENDPOINT');
  if (!bucket) missingEnvVars.push('CLOUD_BACKUP_BUCKET');
  if (!accessKeyId) missingEnvVars.push('CLOUD_BACKUP_ACCESS_KEY_ID');
  if (!secretAccessKey) missingEnvVars.push('CLOUD_BACKUP_SECRET_ACCESS_KEY');
  if (!encryptionKey || encryptionKey.length < 8) missingEnvVars.push('BACKUP_ENCRYPTION_KEY');

  if (missingEnvVars.length > 0) {
    return { config: null, missingEnvVars };
  }
  return {
    config: { endpoint, bucket, region, prefix, accessKeyId, secretAccessKey, encryptionKey, retentionCount },
    missingEnvVars: [],
  };
}

export function getCloudBackupStatus(db: DatabaseSync): CloudBackupStatus {
  const { config, missingEnvVars } = getCloudBackupConfig();
  const stored = readStoredCloudState(db);
  const endpoint = config?.endpoint || (process.env.CLOUD_BACKUP_ENDPOINT || '').trim();
  const providerLabel = endpoint.includes('r2.cloudflarestorage.com')
    ? 'Cloudflare R2'
    : endpoint.includes('amazonaws.com')
      ? 'Amazon S3'
      : endpoint.includes('backblazeb2.com')
        ? 'Backblaze B2'
        : endpoint.includes('digitaloceanspaces.com')
          ? 'DigitalOcean Spaces'
          : endpoint.includes('wasabisys.com')
            ? 'Wasabi'
            : endpoint
              ? 'S3-Compatible Object Storage'
              : 'Not Configured';

  return {
    configured: Boolean(config),
    providerLabel,
    bucket: config?.bucket || '',
    region: config?.region || (process.env.CLOUD_BACKUP_REGION || 'auto'),
    prefix: config?.prefix || 'one-junubi-backups/',
    retentionCount: config?.retentionCount || 30,
    hasEncryptionKey: Boolean((process.env.BACKUP_ENCRYPTION_KEY || '').trim().length >= 8),
    missingEnvVars,
    ...stored,
  };
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function buildCanonicalPath(rawPath: string): string {
  return rawPath
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function buildCanonicalQuery(params: URLSearchParams): string {
  const pairs: [string, string][] = [];
  params.forEach((value, key) => {
    pairs.push([encodeRfc3986(key), encodeRfc3986(value)]);
  });
  pairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  return pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

export async function signedS3Request(
  config: CloudBackupConfig,
  method: 'GET' | 'PUT' | 'DELETE',
  objectKey: string,
  options: { query?: Record<string, string>; body?: Buffer | string; contentType?: string } = {},
): Promise<Response> {
  const endpointUrl = new URL(config.endpoint);
  const keyPath = objectKey ? `/${objectKey.replace(/^\/+/, '')}` : '';
  const basePath = endpointUrl.pathname.replace(/\/+$/, '');
  const fullPath = `${basePath}/${config.bucket}${keyPath}`;
  const targetUrl = new URL(`${endpointUrl.origin}${fullPath}`);

  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      targetUrl.searchParams.set(k, v);
    }
  }

  const bodyBuf = options.body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body, 'utf8');
  const payloadHash = sha256Hex(bodyBuf);

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = targetUrl.host;

  const canonicalHeadersList: [string, string][] = [
    ['host', host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', amzDate],
  ];
  if (options.contentType) {
    canonicalHeadersList.push(['content-type', options.contentType]);
  }
  canonicalHeadersList.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = canonicalHeadersList.map(([k, v]) => `${k}:${v.trim()}\n`).join('');
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(';');

  const canonicalRequest = [
    method,
    buildCanonicalPath(targetUrl.pathname),
    buildCanonicalQuery(targetUrl.searchParams),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, config.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    Host: host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    Authorization: authorization,
  };
  if (options.contentType) {
    headers['Content-Type'] = options.contentType;
  }

  return fetch(targetUrl.toString(), {
    method,
    headers,
    body: method === 'PUT' ? new Uint8Array(bodyBuf) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
}

function parseListObjectsXml(xml: string): CloudBackupObject[] {
  const objects: CloudBackupObject[] = [];
  const blockRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(xml)) !== null) {
    const block = match[1];
    const key = block.match(/<Key>([^<]+)<\/Key>/)?.[1] || '';
    const size = Number(block.match(/<Size>(\d+)<\/Size>/)?.[1] || 0);
    const lastModified = block.match(/<LastModified>([^<]+)<\/LastModified>/)?.[1] || '';
    if (key) {
      objects.push({ key, size, lastModified });
    }
  }
  objects.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
  return objects;
}

export async function listCloudBackups(config: CloudBackupConfig): Promise<CloudBackupObject[]> {
  const res = await signedS3Request(config, 'GET', '', {
    query: { 'list-type': '2', prefix: config.prefix },
  });
  if (!res.ok) {
    throw new Error(`Cloud storage list failed with HTTP ${res.status}`);
  }
  const xml = await res.text();
  return parseListObjectsXml(xml);
}

export async function uploadEncryptedCloudBackup(
  db: DatabaseSync,
  createdBy: string,
  overrideConfig?: CloudBackupConfig,
): Promise<{
  key: string;
  sizeBytes: number;
  sha256: string;
  recordCount: number;
  prunedKeys: string[];
}> {
  const config = overrideConfig || getCloudBackupConfig().config;
  if (!config) {
    const msg = 'Cloud backup storage is not configured (set CLOUD_BACKUP_* and BACKUP_ENCRYPTION_KEY in server secrets).';
    throw new Error(msg);
  }
  const stored = readStoredCloudState(db);
  try {
    const archive = buildBackupArchive(db, createdBy);
    const envelope = encryptBackupArchive(archive, config.encryptionKey);
    const payload = Buffer.from(JSON.stringify(envelope), 'utf8');
    const safeStamp = archive.createdAt.replace(/[:.]/g, '-');
    const key = `${config.prefix}one-junubi-backup-${safeStamp}.ojenc`;

    const res = await signedS3Request(config, 'PUT', key, {
      body: payload,
      contentType: 'application/json',
    });
    if (!res.ok) {
      throw new Error(`Cloud backup upload failed with HTTP ${res.status}`);
    }

    // Apply retention pruning if remote list succeeds
    const prunedKeys: string[] = [];
    try {
      const existing = await listCloudBackups(config);
      for (const old of existing.slice(config.retentionCount)) {
        const delRes = await signedS3Request(config, 'DELETE', old.key);
        if (delRes.ok) {
          prunedKeys.push(old.key);
        }
      }
    } catch {
      // non-fatal if listing/pruning isn't permitted by IAM policy
    }

    writeStoredCloudState(db, {
      ...stored,
      lastUploadAt: archive.createdAt,
      lastUploadKey: key,
      lastUploadSha256: archive.sha256,
      lastUploadRecords: archive.recordCount,
      lastError: null,
    });

    return {
      key,
      sizeBytes: payload.length,
      sha256: archive.sha256,
      recordCount: archive.recordCount,
      prunedKeys,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    writeStoredCloudState(db, { ...stored, lastError: message });
    recordBackupAlert(db, 'failure', `Cloud backup upload failed: ${message}`);
    throw err;
  }
}

export async function verifyRemoteCloudRestore(
  db: DatabaseSync,
  initTargetSchemas: (memDb: DatabaseSync) => void,
  options: { objectKey?: string; overrideConfig?: CloudBackupConfig } = {},
): Promise<{
  ok: boolean;
  objectKey: string;
  checkedAt: string;
  archiveSha256: string;
  exportedRecords: number;
  restoredRecords: number;
  tableCounts: Record<string, { remote: number; restored: number }>;
  error?: string;
}> {
  const checkedAt = new Date().toISOString();
  const config = options.overrideConfig || getCloudBackupConfig().config;
  if (!config) {
    throw new Error('Cloud backup storage is not configured.');
  }
  const stored = readStoredCloudState(db);

  try {
    let targetKey = options.objectKey || stored.lastUploadKey || '';
    if (!targetKey) {
      const items = await listCloudBackups(config);
      targetKey = items[0]?.key || '';
    }
    if (!targetKey) {
      throw new Error('No remote encrypted backup objects found in configured bucket.');
    }

    const res = await signedS3Request(config, 'GET', targetKey);
    if (!res.ok) {
      throw new Error(`Cloud backup download failed with HTTP ${res.status}`);
    }
    const envelope = (await res.json()) as EncryptedBackupEnvelope;
    const archive = decryptBackupArchive(envelope, config.encryptionKey);

    const memDb = new SqliteDatabaseSync(':memory:');
    try {
      initTargetSchemas(memDb);
      const { restoredRecords } = verifyAndRestoreBackup(memDb, archive, 'cloud-restore-verifier', true);
      const tableCounts: Record<string, { remote: number; restored: number }> = {};
      let allMatch = true;
      for (const table of BACKUP_TABLES) {
        const remoteRows = Array.isArray(archive.tables[table]) ? archive.tables[table].length : 0;
        const restoredRows = (memDb.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt;
        tableCounts[table] = { remote: remoteRows, restored: restoredRows };
        if (remoteRows !== restoredRows) allMatch = false;
      }
      const ok = allMatch && restoredRecords === archive.recordCount;
      writeStoredCloudState(db, {
        ...stored,
        lastRemoteRestoreTestAt: checkedAt,
        lastRemoteRestoreOk: ok,
        lastError: ok ? null : 'Remote restore record parity mismatch.',
      });
      if (ok) {
        recordBackupAlert(db, 'recovery', `Remote cloud restore drill PASSED (${targetKey}, ${restoredRecords} records).`);
      }
      return {
        ok,
        objectKey: targetKey,
        checkedAt,
        archiveSha256: archive.sha256,
        exportedRecords: archive.recordCount,
        restoredRecords,
        tableCounts,
      };
    } finally {
      memDb.close();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    writeStoredCloudState(db, {
      ...stored,
      lastRemoteRestoreTestAt: checkedAt,
      lastRemoteRestoreOk: false,
      lastError: message,
    });
    recordBackupAlert(db, 'failure', `Remote cloud restore drill failed: ${message}`);
    return {
      ok: false,
      objectKey: options.objectKey || '',
      checkedAt,
      archiveSha256: '',
      exportedRecords: 0,
      restoredRecords: 0,
      tableCounts: {},
      error: message,
    };
  }
}
