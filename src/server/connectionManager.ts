import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  FAULT_LAYER_LABELS,
  classifyFaultLayer,
  deriveAuditStatus,
  normalizeAuditTitle,
} from '../shared/mediaAudit.ts';
import { isSafeHttpUrl } from '../shared/searchAndMedia.ts';
import type {
  FaultLayer,
  MediaAuditCategoryReport,
  MediaAuditRunRecord,
  MediaAuditStatus,
  MediaAuditSummaryResponse,
  ProviderHealthStat,
} from '../shared/types.ts';

function isBlockedPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '169.254.169.254' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export interface UrlProbeResult {
  ok: boolean;
  httpStatus: number | null;
  contentType: string;
  responseTimeMs: number;
  embedAllowed: boolean;
  faultLayer: FaultLayer;
  reason: string;
}

export async function probeUrlWithTimeout(
  url: string,
  options: { timeoutMs?: number; mode?: 'stream' | 'website' } = {},
): Promise<UrlProbeResult> {
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 5500, 1500), 15000);
  const mode = options.mode ?? 'stream';

  if (!isSafeHttpUrl(url)) {
    return {
      ok: false,
      httpStatus: null,
      contentType: '',
      responseTimeMs: 0,
      embedAllowed: false,
      faultLayer: 'one_junubi_app',
      reason: 'Invalid or unsupported URL scheme',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      ok: false,
      httpStatus: null,
      contentType: '',
      responseTimeMs: 0,
      embedAllowed: false,
      faultLayer: 'one_junubi_app',
      reason: 'Malformed URL',
    };
  }

  if (isBlockedPrivateHost(parsed.hostname)) {
    return {
      ok: false,
      httpStatus: null,
      contentType: '',
      responseTimeMs: 0,
      embedAllowed: false,
      faultLayer: 'one_junubi_app',
      reason: 'Blocked private or loopback host',
    };
  }

  const started = Date.now();
  const tryFetch = async (method: 'HEAD' | 'GET'): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        method,
        redirect: 'follow',
        headers:
          method === 'GET'
            ? { Range: 'bytes=0-1024', 'User-Agent': 'ONE-JUNUBI-Audit/1.0' }
            : { 'User-Agent': 'ONE-JUNUBI-Audit/1.0' },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let resp: Response;
    try {
      resp = await tryFetch('HEAD');
    } catch {
      resp = await tryFetch('GET');
    }
    if (resp.status === 405 || resp.status === 403 || resp.status === 400 || resp.status === 501) {
      try {
        resp = await tryFetch('GET');
      } catch {
        // keep original resp
      }
    }
    if (resp.body) {
      resp.body.cancel().catch(() => {});
    }

    const elapsed = Date.now() - started;
    const ctype = (resp.headers.get('content-type') || '').toLowerCase();
    const xfo = (resp.headers.get('x-frame-options') || '').toLowerCase();
    const csp = (resp.headers.get('content-security-policy') || '').toLowerCase();
    const embedBlockedByHeader =
      xfo.includes('deny') ||
      xfo.includes('sameorigin') ||
      (csp.includes('frame-ancestors') && !csp.includes('frame-ancestors *'));

    if (mode === 'website') {
      const ok = resp.status >= 200 && resp.status < 400;
      return {
        ok,
        httpStatus: resp.status,
        contentType: ctype,
        responseTimeMs: elapsed,
        embedAllowed: !embedBlockedByHeader,
        faultLayer: ok
          ? embedBlockedByHeader
            ? 'browser_embed_restriction'
            : ''
          : classifyFaultLayer({ httpStatus: resp.status, embedAllowed: !embedBlockedByHeader }),
        reason: ok ? '' : `Website HTTP ${resp.status}`,
      };
    }

    const validStreamType =
      !ctype ||
      ctype.includes('audio') ||
      ctype.includes('video') ||
      ctype.includes('mpegurl') ||
      ctype.includes('octet-stream') ||
      ctype.includes('mp4') ||
      ctype.includes('aac') ||
      ctype.includes('ogg') ||
      ctype.includes('x-scpls') ||
      ctype.includes('application/vnd.apple');

    if ((resp.ok || resp.status === 206) && validStreamType) {
      const looksLikeHls = ctype.includes('mpegurl') || parsed.pathname.toLowerCase().endsWith('.m3u8');
      if (looksLikeHls) {
        try {
          const plController = new AbortController();
          const plTimer = setTimeout(() => plController.abort(), Math.min(timeoutMs, 4500));
          const plResp = await fetch(url, {
            method: 'GET',
            redirect: 'follow',
            headers: { 'User-Agent': 'ONE-JUNUBI-Audit/1.0' },
            signal: plController.signal,
          });
          clearTimeout(plTimer);
          if (plResp.ok) {
            const plText = (await plResp.text()).slice(0, 8192);
            if (plText.includes('#EXT-X-STREAM-INF')) {
              const lines = plText.split(/\r?\n/).map((l) => l.trim());
              const firstVariant = lines.find((l) => l && !l.startsWith('#'));
              if (firstVariant) {
                const variantUrl = new URL(firstVariant, plResp.url || url).toString();
                const varController = new AbortController();
                const varTimer = setTimeout(() => varController.abort(), Math.min(timeoutMs, 4500));
                const varResp = await fetch(variantUrl, {
                  method: 'GET',
                  redirect: 'follow',
                  headers: { 'User-Agent': 'ONE-JUNUBI-Audit/1.0' },
                  signal: varController.signal,
                });
                clearTimeout(varTimer);
                if (varResp.body) varResp.body.cancel().catch(() => {});
                if (!varResp.ok && varResp.status !== 206) {
                  const geoblock = plResp.headers.get('x-geoblock') || varResp.headers.get('x-geoblock') || '';
                  return {
                    ok: false,
                    httpStatus: varResp.status,
                    contentType: (varResp.headers.get('content-type') || ctype).toLowerCase(),
                    responseTimeMs: Date.now() - started,
                    embedAllowed: varResp.status !== 403 && !embedBlockedByHeader,
                    faultLayer: geoblock ? 'external_broadcaster' : classifyFaultLayer({ httpStatus: varResp.status, embedAllowed: !embedBlockedByHeader }),
                    reason: `HLS variant playlist HTTP ${varResp.status}${geoblock ? ' (geo-restricted/unavailable)' : ''}`,
                  };
                }
              }
            }
          }
        } catch {
          // If variant probe itself times out, preserve honest note rather than throwing
        }
      }
      return {
        ok: true,
        httpStatus: resp.status,
        contentType: ctype,
        responseTimeMs: elapsed,
        embedAllowed: !embedBlockedByHeader,
        faultLayer: '',
        reason: '',
      };
    }

    const badHtml = (resp.ok || resp.status === 206) && ctype.includes('text/html');
    const reason = badHtml
      ? `Expected media stream, got HTML page`
      : `HTTP ${resp.status}${ctype ? ` (${ctype.split(';')[0]})` : ''}`;
    return {
      ok: false,
      httpStatus: resp.status,
      contentType: ctype,
      responseTimeMs: elapsed,
      embedAllowed: resp.status !== 403 && resp.status !== 401 && !embedBlockedByHeader,
      faultLayer: classifyFaultLayer({
        httpStatus: resp.status,
        contentType: ctype,
        embedAllowed: resp.status !== 403 && resp.status !== 401 && !embedBlockedByHeader,
      }),
      reason,
    };
  } catch (err) {
    const elapsed = Date.now() - started;
    const msg = err instanceof Error ? err.message : 'Network error';
    const isTimeout = msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout');
    return {
      ok: false,
      httpStatus: null,
      contentType: '',
      responseTimeMs: elapsed,
      embedAllowed: true,
      faultLayer: classifyFaultLayer({ errorMessage: msg }),
      reason: isTimeout ? `Timed out after ${timeoutMs}ms` : msg.slice(0, 140),
    };
  }
}

export function recordProviderHealthSample(
  db: DatabaseSync,
  providerNameOrSlug: string,
  sample: {
    ok: boolean;
    responseTimeMs: number;
    startupTimeMs?: number | null;
    interruptionCount?: number;
    errorMessage?: string;
    faultLayer?: FaultLayer;
  },
): void {
  const slug = (providerNameOrSlug || 'unknown').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 64);
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT * FROM provider_health_stats WHERE provider_slug = ?')
    .get(slug) as Record<string, unknown> | undefined;

  const prevTotal = Number(existing?.total_checks || 0);
  const prevAvg = existing?.avg_response_time_ms === null || existing?.avg_response_time_ms === undefined
    ? sample.responseTimeMs
    : Number(existing.avg_response_time_ms);
  const nextTotal = prevTotal + 1;
  const nextAvg = Math.round((prevAvg * prevTotal + Math.max(0, sample.responseTimeMs)) / nextTotal);
  const nextSuccess = Number(existing?.success_count || 0) + (sample.ok ? 1 : 0);
  const nextFailure = Number(existing?.failure_count || 0) + (sample.ok ? 0 : 1);
  const failureRate = nextFailure / Math.max(1, nextTotal);
  const cooldownUntil =
    !sample.ok && nextFailure >= 3 && failureRate >= 0.65
      ? new Date(Date.now() + 20 * 60_000).toISOString()
      : sample.ok
        ? null
        : (existing?.cooldown_until ? String(existing.cooldown_until) : null);

  const hasStartup = typeof sample.startupTimeMs === 'number' && Number.isFinite(sample.startupTimeMs) && sample.startupTimeMs > 0;
  const prevSamples = Number(existing?.playback_samples_count || 0);
  const prevAvgStartup = existing?.avg_startup_time_ms === null || existing?.avg_startup_time_ms === undefined
    ? 0
    : Number(existing.avg_startup_time_ms);
  const nextSamples = hasStartup ? prevSamples + 1 : prevSamples;
  const nextAvgStartup = hasStartup
    ? Math.round((prevAvgStartup * prevSamples + Math.min(sample.startupTimeMs!, 30000)) / nextSamples)
    : existing?.avg_startup_time_ms === null || existing?.avg_startup_time_ms === undefined
      ? null
      : Number(existing.avg_startup_time_ms);
  const nextLastStartup = hasStartup
    ? Math.round(Math.min(sample.startupTimeMs!, 30000))
    : existing?.last_startup_time_ms === null || existing?.last_startup_time_ms === undefined
      ? null
      : Number(existing.last_startup_time_ms);
  const nextInterruptions =
    Number(existing?.interruption_count || 0) + Math.max(0, Math.round(Number(sample.interruptionCount || 0)));

  db.prepare(`
    INSERT INTO provider_health_stats (
      provider_slug, avg_response_time_ms, last_response_time_ms,
      avg_startup_time_ms, last_startup_time_ms, interruption_count, playback_samples_count,
      total_checks, success_count, failure_count, timeout_ms, cooldown_until, last_success_at,
      last_error_at, last_error_message, fault_layer, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider_slug) DO UPDATE SET
      avg_response_time_ms = excluded.avg_response_time_ms,
      last_response_time_ms = excluded.last_response_time_ms,
      avg_startup_time_ms = COALESCE(excluded.avg_startup_time_ms, provider_health_stats.avg_startup_time_ms),
      last_startup_time_ms = COALESCE(excluded.last_startup_time_ms, provider_health_stats.last_startup_time_ms),
      interruption_count = excluded.interruption_count,
      playback_samples_count = excluded.playback_samples_count,
      total_checks = excluded.total_checks,
      success_count = excluded.success_count,
      failure_count = excluded.failure_count,
      cooldown_until = excluded.cooldown_until,
      last_success_at = COALESCE(excluded.last_success_at, provider_health_stats.last_success_at),
      last_error_at = COALESCE(excluded.last_error_at, provider_health_stats.last_error_at),
      last_error_message = CASE WHEN excluded.last_error_message != '' THEN excluded.last_error_message ELSE provider_health_stats.last_error_message END,
      fault_layer = excluded.fault_layer,
      updated_at = excluded.updated_at
  `).run(
    slug,
    nextAvg,
    Math.max(0, Math.round(sample.responseTimeMs)),
    nextAvgStartup,
    nextLastStartup,
    nextInterruptions,
    nextSamples,
    nextTotal,
    nextSuccess,
    nextFailure,
    Number(existing?.timeout_ms || 8000),
    cooldownUntil,
    sample.ok ? now : null,
    sample.ok ? null : now,
    sample.ok ? '' : (sample.errorMessage || '').slice(0, 200),
    sample.ok ? '' : sample.faultLayer || 'external_broadcaster',
    now,
  );
}

export function detectAndMarkDuplicates(db: DatabaseSync): {
  duplicateGroups: number;
  markedDuplicates: number;
} {
  const rows = db
    .prepare(`
      SELECT id, domain, title, country, playback_url, thumbnail_url, source_url, stream_health, audit_status, last_verified_at
      FROM universe_items
      WHERE is_active = 1
      ORDER BY
        CASE WHEN audit_status = 'VERIFIED_WORKING' THEN 0
             WHEN stream_health = 'verified' AND last_verified_at IS NOT NULL THEN 1
             WHEN playback_url != '' THEN 2
             ELSE 3 END ASC,
        CASE WHEN thumbnail_url != '' THEN 0 ELSE 1 END ASC,
        CASE WHEN source_url != '' THEN 0 ELSE 1 END ASC,
        id ASC
    `)
    .all() as Record<string, unknown>[];

  const byKey = new Map<string, string>();
  const byUrl = new Map<string, string>();
  const dupGroups = new Set<string>();
  let markedDuplicates = 0;

  const markDup = db.prepare(
    "UPDATE universe_items SET audit_status = 'DUPLICATE', stream_health = 'duplicate', duplicate_of_id = ? WHERE id = ?",
  );
  const clearStaleDup = db.prepare(
    "UPDATE universe_items SET duplicate_of_id = '' WHERE id = ? AND duplicate_of_id != ''",
  );

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const r of rows) {
      const id = String(r.id);
      const domain = String(r.domain);
      const normTitle = normalizeAuditTitle(String(r.title || ''));
      const normCountry = String(r.country || '').trim().toLowerCase();
      const titleKey = normTitle.length >= 3 ? `${domain}::${normCountry}::${normTitle}` : '';
      const pbUrl = String(r.playback_url || '').trim().toLowerCase();
      const urlKey = pbUrl && pbUrl.startsWith('http') ? `${domain}::url::${pbUrl}` : '';

      const existingCanonical = (urlKey && byUrl.get(urlKey)) || (titleKey && byKey.get(titleKey)) || '';
      if (existingCanonical && existingCanonical !== id) {
        dupGroups.add(existingCanonical);
        markDup.run(existingCanonical, id);
        markedDuplicates += 1;
        continue;
      }

      if (titleKey) byKey.set(titleKey, id);
      if (urlKey) byUrl.set(urlKey, id);
      clearStaleDup.run(id);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return { duplicateGroups: dupGroups.size, markedDuplicates };
}

export function backfillMissingAuditStatuses(db: DatabaseSync): void {
  // Never leave externally listed items falsely labeled VERIFIED_WORKING without an actual live check
  db.exec(`
    UPDATE universe_items
    SET audit_status = CASE
      WHEN duplicate_of_id != '' OR stream_health = 'duplicate' THEN 'DUPLICATE'
      WHEN stream_health = 'retired' THEN 'OFFLINE'
      WHEN playback_kind = 'external' OR playback_url = '' THEN
        CASE WHEN official_website_status = 'unreachable' THEN 'OFFLINE' ELSE 'OFFICIAL_WEBSITE_AVAILABLE' END
      WHEN playback_kind = 'youtube' THEN
        CASE WHEN embed_allowed = 0 THEN 'EXTERNAL_PLAYER_REQUIRED'
             WHEN stream_health = 'verified' AND last_verified_at IS NOT NULL THEN 'VERIFIED_WORKING'
             ELSE 'EXTERNAL_PLAYER_REQUIRED' END
      WHEN stream_health = 'verified' AND last_verified_at IS NOT NULL THEN 'VERIFIED_WORKING'
      WHEN stream_health = 'intermittent' THEN 'TEMPORARILY_UNAVAILABLE'
      WHEN stream_health = 'failed' THEN
        CASE WHEN LOWER(failure_reason) LIKE '%404%' OR LOWER(failure_reason) LIKE '%410%' OR LOWER(failure_reason) LIKE '%enotfound%' THEN 'OFFLINE'
             WHEN LOWER(failure_reason) LIKE '%403%' OR LOWER(failure_reason) LIKE '%401%' OR LOWER(failure_reason) LIKE '%cors%' THEN 'EXTERNAL_PLAYER_REQUIRED'
             ELSE 'STREAM_ERROR' END
      ELSE 'UNDER_INVESTIGATION'
    END
    WHERE audit_status = 'UNDER_INVESTIGATION' OR audit_status = '' OR (audit_status = 'VERIFIED_WORKING' AND last_verified_at IS NULL AND playback_kind != 'external');
  `);
}

export async function repairTvLogosFromIptvOrg(db: DatabaseSync): Promise<{ logosIndexed: number; logosApplied: number }> {
  interface IptvLogo {
    channel: string;
    url: string;
    format?: string;
    width?: number;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  let logos: IptvLogo[] = [];
  try {
    const resp = await fetch('https://iptv-org.github.io/api/logos.json', {
      signal: controller.signal,
      headers: { 'User-Agent': 'ONE-JUNUBI-Audit/1.0' },
    });
    if (!resp.ok) return { logosIndexed: 0, logosApplied: 0 };
    logos = (await resp.json()) as IptvLogo[];
  } catch {
    return { logosIndexed: 0, logosApplied: 0 };
  } finally {
    clearTimeout(timer);
  }

  const bestLogoByChan = new Map<string, string>();
  for (const l of logos) {
    if (!l?.channel || !l?.url || !isSafeHttpUrl(l.url)) continue;
    if (!l.url.startsWith('https://')) continue;
    const host = l.url.toLowerCase();
    if (host.includes('imgur.com')) continue;
    if (!bestLogoByChan.has(l.channel)) {
      bestLogoByChan.set(l.channel, l.url);
    }
  }

  const missingRows = db
    .prepare("SELECT id, external_id FROM universe_items WHERE domain = 'tv' AND (thumbnail_url = '' OR thumbnail_url IS NULL)")
    .all() as { id: string; external_id: string }[];

  const upd = db.prepare('UPDATE universe_items SET thumbnail_url = ? WHERE id = ?');
  let applied = 0;
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const r of missingRows) {
      const ext = r.external_id.startsWith('iptv-') ? r.external_id.slice(5) : r.external_id;
      const logoUrl = bestLogoByChan.get(ext);
      if (logoUrl) {
        upd.run(logoUrl, r.id);
        applied += 1;
      }
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return { logosIndexed: bestLogoByChan.size, logosApplied: applied };
}

export async function runFullDirectoryAudit(
  db: DatabaseSync,
  options: {
    scope?: 'all' | 'tv' | 'radio' | 'movie' | 'sports' | 'music' | 'untested_only';
    limit?: number;
    concurrency?: number;
    timeoutMs?: number;
    repairLogos?: boolean;
    includeWebsites?: boolean;
  } = {},
): Promise<MediaAuditRunRecord> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const scope = options.scope ?? 'all';
  const limit = Math.min(Math.max(options.limit ?? 300, 1), 3000);
  const concurrency = Math.min(Math.max(options.concurrency ?? 24, 2), 40);
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 4500, 1500), 10000);

  let logosRepaired = 0;
  if (options.repairLogos) {
    const logoRes = await repairTvLogosFromIptvOrg(db);
    logosRepaired = logoRes.logosApplied;
  }

  const dupRes = detectAndMarkDuplicates(db);

  const where: string[] = ['is_active = 1', "audit_status != 'DUPLICATE'"];
  const args: (string | number)[] = [];
  if (scope === 'tv') where.push("domain = 'tv'");
  else if (scope === 'radio') where.push("domain = 'radio'");
  else if (scope === 'movie') where.push("domain IN ('movie', 'series')");
  else if (scope === 'sports') where.push("domain IN ('football', 'sports')");
  else if (scope === 'music') where.push("domain IN ('music', 'podcast')");
  else if (scope === 'untested_only') where.push("audit_status = 'UNDER_INVESTIGATION'");

  if (!options.includeWebsites) {
    where.push("playback_url != '' AND playback_kind IN ('hls', 'audio', 'mp4')");
  }

  const rows = db
    .prepare(`
      SELECT id, domain, source_provider, source_url, playback_url, playback_kind, consecutive_failures, embed_allowed
      FROM universe_items
      WHERE ${where.join(' AND ')}
      ORDER BY COALESCE(last_checked_at, '') ASC, CASE WHEN domain = 'tv' THEN 0 WHEN domain = 'radio' THEN 1 ELSE 2 END ASC
      LIMIT ?
    `)
    .all(...args, limit) as Record<string, unknown>[];

  let verifiedCount = 0;
  let websiteOnlyCount = 0;
  let externalRequiredCount = 0;
  let unavailableCount = 0;
  let errorCount = 0;
  let offlineCount = 0;
  let responseSum = 0;
  let responseCount = 0;

  const updItem = db.prepare(`
    UPDATE universe_items
    SET stream_health = ?,
        audit_status = ?,
        is_playable = ?,
        response_time_ms = ?,
        embed_allowed = ?,
        fault_layer = ?,
        failure_reason = ?,
        consecutive_failures = ?,
        official_website_status = ?,
        last_checked_at = ?,
        last_verified_at = CASE WHEN ? IS NOT NULL THEN ? ELSE last_verified_at END
    WHERE id = ?
  `);

  for (let i = 0; i < rows.length; i += concurrency) {
    const chunk = rows.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (r) => {
        const id = String(r.id);
        const provider = String(r.source_provider || 'direct');
        const playbackUrl = String(r.playback_url || '');
        const sourceUrl = String(r.source_url || '');
        const kind = String(r.playback_kind || 'external');
        const prevFailures = Number(r.consecutive_failures || 0);
        const nowIso = new Date().toISOString();

        const isDirectStream = Boolean(playbackUrl) && (kind === 'hls' || kind === 'audio' || kind === 'mp4');
        const probe = await probeUrlWithTimeout(isDirectStream ? playbackUrl : sourceUrl, {
          timeoutMs,
          mode: isDirectStream ? 'stream' : 'website',
        });

        responseSum += probe.responseTimeMs;
        responseCount += 1;

        recordProviderHealthSample(db, provider, {
          ok: probe.ok,
          responseTimeMs: probe.responseTimeMs,
          errorMessage: probe.reason,
          faultLayer: probe.faultLayer,
        });

        let streamHealth: string;
        let isPlayable = 0;
        let auditStatus: MediaAuditStatus;
        let websiteStatus = 'untested';
        let lastVerifiedAt: string | null = null;
        const nextFailures = probe.ok ? 0 : prevFailures + 1;

        if (!isDirectStream) {
          websiteStatus = probe.ok ? 'reachable' : 'unreachable';
          streamHealth = 'external_only';
          isPlayable = kind === 'youtube' ? 1 : 0;
          auditStatus = probe.ok
            ? probe.embedAllowed
              ? kind === 'youtube'
                ? 'EXTERNAL_PLAYER_REQUIRED'
                : 'OFFICIAL_WEBSITE_AVAILABLE'
              : 'EXTERNAL_PLAYER_REQUIRED'
            : 'OFFLINE';
          if (auditStatus === 'OFFICIAL_WEBSITE_AVAILABLE') websiteOnlyCount += 1;
          else if (auditStatus === 'EXTERNAL_PLAYER_REQUIRED') externalRequiredCount += 1;
          else offlineCount += 1;
        } else if (probe.ok) {
          streamHealth = 'verified';
          isPlayable = 1;
          auditStatus = 'VERIFIED_WORKING';
          lastVerifiedAt = nowIso;
          verifiedCount += 1;
        } else {
          streamHealth = probe.httpStatus && probe.httpStatus >= 500 ? 'intermittent' : 'failed';
          isPlayable = 0;
          auditStatus = deriveAuditStatus({
            streamHealth,
            playbackKind: kind,
            playbackUrl,
            sourceUrl,
            httpStatus: probe.httpStatus,
            failureReason: probe.reason,
            embedAllowed: probe.embedAllowed,
          });
          if (auditStatus === 'TEMPORARILY_UNAVAILABLE') unavailableCount += 1;
          else if (auditStatus === 'EXTERNAL_PLAYER_REQUIRED') externalRequiredCount += 1;
          else if (auditStatus === 'OFFLINE') offlineCount += 1;
          else errorCount += 1;
        }

        updItem.run(
          streamHealth,
          auditStatus,
          isPlayable,
          probe.responseTimeMs,
          probe.embedAllowed ? 1 : 0,
          probe.ok ? '' : probe.faultLayer,
          probe.ok ? '' : probe.reason,
          nextFailures,
          websiteStatus,
          nowIso,
          lastVerifiedAt,
          lastVerifiedAt,
          id,
        );
      }),
    );
  }

  const finishedAt = new Date().toISOString();
  const durationMs = Date.now() - startMs;
  const avgResponseTimeMs = responseCount > 0 ? Math.round(responseSum / responseCount) : null;
  const runId = `audrun-${crypto.randomUUID()}`;

  db.prepare(`
    INSERT INTO media_audit_runs (
      id, scope, checked_count, verified_count, website_only_count,
      external_required_count, unavailable_count, error_count, offline_count,
      duplicates_detected, logos_repaired, avg_response_time_ms, duration_ms, started_at, finished_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    runId,
    scope,
    rows.length,
    verifiedCount,
    websiteOnlyCount,
    externalRequiredCount,
    unavailableCount,
    errorCount,
    offlineCount,
    dupRes.markedDuplicates,
    logosRepaired,
    avgResponseTimeMs,
    durationMs,
    startedAt,
    finishedAt,
  );

  return {
    id: runId,
    scope,
    checkedCount: rows.length,
    verifiedCount,
    websiteOnlyCount,
    externalRequiredCount,
    unavailableCount,
    errorCount,
    offlineCount,
    duplicatesDetected: dupRes.markedDuplicates,
    logosRepaired,
    avgResponseTimeMs,
    durationMs,
    startedAt,
    finishedAt,
  };
}

export function computeMediaAuditSummary(db: DatabaseSync): MediaAuditSummaryResponse {
  backfillMissingAuditStatuses(db);

  const specs: { group: MediaAuditCategoryReport['group']; labelEn: string; labelAr: string; where: string }[] = [
    { group: 'tv', labelEn: 'Television', labelAr: 'التلفزيون المباشر', where: "domain = 'tv'" },
    { group: 'radio', labelEn: 'Radio', labelAr: 'الإذاعة العالمية', where: "domain = 'radio'" },
    { group: 'movie_series', labelEn: 'Movies & Series', labelAr: 'الأفلام والمسلسلات', where: "domain IN ('movie', 'series')" },
    { group: 'sports', labelEn: 'Football & Sports', labelAr: 'كرة القدم والرياضة', where: "domain IN ('football', 'sports')" },
    { group: 'other', labelEn: 'Music, News, Video & Other', labelAr: 'الموسيقى والأخبار والفيديو', where: "domain NOT IN ('tv', 'radio', 'movie', 'series', 'football', 'sports')" },
    { group: 'total', labelEn: 'All Worldwide Directory', labelAr: 'إجمالي الدليل العالمي', where: '1=1' },
  ];

  const categories: MediaAuditCategoryReport[] = specs.map((s) => {
    const r = db
      .prepare(`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN audit_status = 'VERIFIED_WORKING' THEN 1 ELSE 0 END) AS verifiedWorking,
               SUM(CASE WHEN audit_status = 'OFFICIAL_WEBSITE_AVAILABLE' THEN 1 ELSE 0 END) AS officialWebsiteAvailable,
               SUM(CASE WHEN audit_status = 'EXTERNAL_PLAYER_REQUIRED' THEN 1 ELSE 0 END) AS externalPlayerRequired,
               SUM(CASE WHEN audit_status = 'TEMPORARILY_UNAVAILABLE' THEN 1 ELSE 0 END) AS temporarilyUnavailable,
               SUM(CASE WHEN audit_status = 'STREAM_ERROR' THEN 1 ELSE 0 END) AS streamError,
               SUM(CASE WHEN audit_status = 'OFFLINE' THEN 1 ELSE 0 END) AS offline,
               SUM(CASE WHEN audit_status = 'UNDER_INVESTIGATION' THEN 1 ELSE 0 END) AS underInvestigation,
               SUM(CASE WHEN audit_status = 'DUPLICATE' THEN 1 ELSE 0 END) AS duplicate,
               SUM(CASE WHEN thumbnail_url = '' OR thumbnail_url IS NULL THEN 1 ELSE 0 END) AS missingLogos,
               SUM(CASE WHEN summary = '' OR summary IS NULL THEN 1 ELSE 0 END) AS missingDescriptions,
               AVG(CASE WHEN response_time_ms IS NOT NULL AND response_time_ms > 0 THEN response_time_ms END) AS avgMs
        FROM universe_items
        WHERE is_active = 1 AND ${s.where}
      `)
      .get() as Record<string, number | null>;

    return {
      group: s.group,
      labelEn: s.labelEn,
      labelAr: s.labelAr,
      total: Number(r.total || 0),
      verifiedWorking: Number(r.verifiedWorking || 0),
      officialWebsiteAvailable: Number(r.officialWebsiteAvailable || 0),
      externalPlayerRequired: Number(r.externalPlayerRequired || 0),
      temporarilyUnavailable: Number(r.temporarilyUnavailable || 0),
      streamError: Number(r.streamError || 0),
      offline: Number(r.offline || 0),
      underInvestigation: Number(r.underInvestigation || 0),
      duplicate: Number(r.duplicate || 0),
      missingLogos: Number(r.missingLogos || 0),
      missingDescriptions: Number(r.missingDescriptions || 0),
      avgResponseTimeMs: r.avgMs ? Math.round(Number(r.avgMs)) : null,
    };
  });

  const totalRow = categories[categories.length - 1];
  const curatedMediaCount = (db.prepare('SELECT COUNT(*) AS cnt FROM media_items WHERE is_active = 1').get() as { cnt: number }).cnt;
  const countriesCount = (
    db.prepare("SELECT COUNT(DISTINCT country) AS cnt FROM universe_items WHERE is_active = 1 AND country != ''").get() as { cnt: number }
  ).cnt;

  const providerRows = db
    .prepare('SELECT * FROM provider_health_stats ORDER BY failure_count DESC, avg_response_time_ms DESC LIMIT 40')
    .all() as Record<string, unknown>[];

  const providerHealth: ProviderHealthStat[] = providerRows.map((p) => ({
    providerSlug: String(p.provider_slug),
    avgResponseTimeMs: p.avg_response_time_ms === null ? null : Number(p.avg_response_time_ms),
    lastResponseTimeMs: p.last_response_time_ms === null ? null : Number(p.last_response_time_ms),
    avgStartupTimeMs: p.avg_startup_time_ms === null || p.avg_startup_time_ms === undefined ? null : Number(p.avg_startup_time_ms),
    lastStartupTimeMs: p.last_startup_time_ms === null || p.last_startup_time_ms === undefined ? null : Number(p.last_startup_time_ms),
    interruptionCount: Number(p.interruption_count || 0),
    playbackSamplesCount: Number(p.playback_samples_count || 0),
    totalChecks: Number(p.total_checks || 0),
    successCount: Number(p.success_count || 0),
    failureCount: Number(p.failure_count || 0),
    timeoutMs: Number(p.timeout_ms || 8000),
    cooldownUntil: p.cooldown_until ? String(p.cooldown_until) : null,
    lastSuccessAt: p.last_success_at ? String(p.last_success_at) : null,
    lastErrorAt: p.last_error_at ? String(p.last_error_at) : null,
    lastErrorMessage: String(p.last_error_message || ''),
    faultLayer: String(p.fault_layer || '') as FaultLayer,
    updatedAt: String(p.updated_at || ''),
  }));

  const playbackAgg = db
    .prepare(`
      SELECT AVG(CASE WHEN startup_time_ms IS NOT NULL AND startup_time_ms > 0 THEN startup_time_ms END) AS avgStartup,
             SUM(COALESCE(interruption_count, 0)) AS totalInterruptions
      FROM universe_items
      WHERE is_active = 1
    `)
    .get() as { avgStartup: number | null; totalInterruptions: number | null };

  const slowProvidersCount = (
    db
      .prepare(`
        SELECT COUNT(*) AS cnt FROM provider_health_stats
        WHERE COALESCE(avg_startup_time_ms, avg_response_time_ms, 0) >= 4000
      `)
      .get() as { cnt: number }
  ).cnt;

  const countriesList = (
    db
      .prepare("SELECT DISTINCT country FROM universe_items WHERE is_active = 1 AND country != '' ORDER BY country ASC LIMIT 160")
      .all() as { country: string }[]
  ).map((r) => r.country);

  const providersList = (
    db
      .prepare("SELECT DISTINCT source_provider FROM universe_items WHERE is_active = 1 AND source_provider != '' ORDER BY source_provider ASC LIMIT 80")
      .all() as { source_provider: string }[]
  ).map((r) => r.source_provider);

  const faultRows = db
    .prepare("SELECT fault_layer AS faultLayer, COUNT(*) AS cnt FROM universe_items WHERE is_active = 1 AND fault_layer != '' GROUP BY fault_layer ORDER BY cnt DESC")
    .all() as { faultLayer: string; cnt: number }[];

  const faultBreakdown = faultRows.map((f) => ({
    faultLayer: f.faultLayer,
    label: FAULT_LAYER_LABELS[f.faultLayer as Exclude<FaultLayer, ''>]?.en || f.faultLayer,
    count: Number(f.cnt || 0),
  }));

  const runsRows = db
    .prepare('SELECT * FROM media_audit_runs ORDER BY finished_at DESC LIMIT 12')
    .all() as Record<string, unknown>[];

  const recentRuns: MediaAuditRunRecord[] = runsRows.map((r) => ({
    id: String(r.id),
    scope: String(r.scope),
    checkedCount: Number(r.checked_count || 0),
    verifiedCount: Number(r.verified_count || 0),
    websiteOnlyCount: Number(r.website_only_count || 0),
    externalRequiredCount: Number(r.external_required_count || 0),
    unavailableCount: Number(r.unavailable_count || 0),
    errorCount: Number(r.error_count || 0),
    offlineCount: Number(r.offline_count || 0),
    duplicatesDetected: Number(r.duplicates_detected || 0),
    logosRepaired: Number(r.logos_repaired || 0),
    avgResponseTimeMs: r.avg_response_time_ms === null ? null : Number(r.avg_response_time_ms),
    durationMs: Number(r.duration_ms || 0),
    startedAt: String(r.started_at),
    finishedAt: String(r.finished_at),
  }));

  return {
    generatedAt: new Date().toISOString(),
    totalRecords: totalRow.total,
    curatedMediaCount,
    uniqueRecords: Math.max(0, totalRow.total - totalRow.duplicate),
    countriesCount,
    avgStartupTimeMs: playbackAgg?.avgStartup ? Math.round(Number(playbackAgg.avgStartup)) : null,
    totalInterruptions: Number(playbackAgg?.totalInterruptions || 0),
    slowProvidersCount,
    countries: countriesList,
    providers: providersList,
    categories,
    providerHealth,
    faultBreakdown,
    recentRuns,
  };
}
