import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { SOUTH_SUDAN_DIRECTORY } from '../shared/southSudanDirectory.ts';

function deterministicId(key: string): string {
  return `uni-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 16)}`;
}

/**
 * Idempotently seeds newly verified South Sudan TV, Radio, Digital Media,
 * and Official YouTube channel records into `universe_items`.
 *
 * - Never deletes or overwrites unrelated existing records.
 * - Uses deterministic dedup_hash so repeated runs produce zero duplicates.
 * - Preserves honest audit_status and measured response_time_ms.
 */
export function seedSouthSudanMediaDirectory(db: DatabaseSync): {
  inserted: number;
  updated: number;
  skippedPreExisting: number;
} {
  let inserted = 0;
  let updated = 0;
  let skippedPreExisting = 0;
  const now = new Date().toISOString();

  const existingByDedup = db.prepare(`SELECT id FROM universe_items WHERE dedup_hash = ? LIMIT 1`);
  const insertStmt = db.prepare(`
    INSERT INTO universe_items (
      id, external_id, dedup_hash, domain, media_type, content_format,
      genres_json, release_year, age_rating, cast_or_director, sub_category,
      title, title_ar, summary, summary_ar, region, country, country_ar,
      language, creator_or_publisher, source_provider, source_url,
      playback_url, youtube_id, playback_kind, is_playable, is_live,
      stream_health, last_checked_at, thumbnail_url, published_at,
      event_date, location_text, watch_providers_json, metric_label, metric_value,
      is_trending, is_featured, is_approved, is_active, created_at, updated_at,
      failure_reason, alternative_stream_url, subtitles_url, is_downloadable,
      audit_status, response_time_ms, embed_allowed, fault_layer,
      consecutive_failures, last_verified_at, duplicate_of_id, official_website_status
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, NULL, 'General', '', ?,
      ?, ?, ?, ?, 'africa', 'South Sudan', 'جنوب السودان',
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, '', ?,
      '', ?, '[]', '', 0,
      0, ?, 1, 1, ?, ?,
      ?, '', '', 0,
      ?, ?, ?, '',
      ?, ?, '', ?
    )
  `);

  const updateStmt = db.prepare(`
    UPDATE universe_items
    SET
      title = ?,
      title_ar = ?,
      summary = ?,
      summary_ar = ?,
      sub_category = ?,
      source_url = ?,
      playback_url = ?,
      audit_status = ?,
      response_time_ms = ?,
      stream_health = ?,
      official_website_status = ?,
      last_checked_at = ?,
      updated_at = ?
    WHERE id = ?
  `);

  for (const item of SOUTH_SUDAN_DIRECTORY) {
    // Do not duplicate records already present from prior imports/seeds
    if (item.wasPreExistingInDb) {
      skippedPreExisting += 1;
      continue;
    }
    // Skip umbrella investigation rows that have no official URL or stream
    if (!item.officialWebsite && !item.streamUrl && item.playbackMode === 'unavailable') {
      skippedPreExisting += 1;
      continue;
    }

    const dedupKey = `ss-dir:${item.id}`;
    const existing = existingByDedup.get(dedupKey) as { id: string } | undefined;

    const playbackKind =
      item.playbackMode === 'direct_audio'
        ? 'audio'
        : item.playbackMode === 'youtube_embed'
          ? 'youtube'
          : 'external';
    const isPlayable = item.playbackMode === 'direct_audio' || item.playbackMode === 'youtube_embed' ? 1 : 0;
    const isLive = item.domain === 'tv' || item.domain === 'radio' ? 1 : 0;
    const streamHealth =
      item.auditStatus === 'VERIFIED_WORKING'
        ? 'online'
        : item.auditStatus === 'OFFICIAL_WEBSITE_AVAILABLE'
          ? 'external'
          : 'degraded';
    const websiteStatus =
      item.httpStatus === 200
        ? 'working'
        : item.httpStatus === 0 || (item.httpStatus !== null && item.httpStatus >= 400)
          ? 'unreachable'
          : 'unknown';
    const subCategory = `South Sudan · ${item.section.replace(/_/g, ' ')}`;
    const primaryUrl = item.officialWebsite || item.officialSocialUrl || item.streamUrl;

    if (existing) {
      updateStmt.run(
        item.name,
        item.nameAr,
        item.descriptionEn,
        item.descriptionAr,
        subCategory,
        primaryUrl,
        item.streamUrl || primaryUrl,
        item.auditStatus,
        item.responseTimeMs,
        streamHealth,
        websiteStatus,
        now,
        now,
        existing.id,
      );
      updated += 1;
    } else {
      const id = deterministicId(dedupKey);
      const failureReason = item.notesEn || '';
      const consecutiveFailures = item.auditStatus === 'TEMPORARILY_UNAVAILABLE' ? 1 : 0;
      const verifiedAt = item.auditStatus === 'VERIFIED_WORKING' ? now : '';
      const embedAllowed = isPlayable;
      const contentFormat = item.domain === 'tv' ? 'broadcast' : item.domain === 'radio' ? 'audio_live' : 'digital';
      const genres = JSON.stringify(['South Sudan', item.section]);
      const isFeatured = item.section === 'national_tv' || item.id === 'ss-rad-capital' ? 1 : 0;

      insertStmt.run(
        id,
        item.id,
        dedupKey,
        item.domain,
        item.domain,
        contentFormat,
        genres,
        subCategory,
        item.name,
        item.nameAr,
        item.descriptionEn,
        item.descriptionAr,
        item.language,
        item.owner,
        item.discoverySource,
        primaryUrl,
        item.streamUrl || primaryUrl,
        item.youtubeId,
        playbackKind,
        isPlayable,
        isLive,
        streamHealth,
        now,
        now,
        item.cityOrRegion,
        isFeatured,
        now,
        now,
        failureReason,
        item.auditStatus,
        item.responseTimeMs,
        embedAllowed,
        consecutiveFailures,
        verifiedAt,
        websiteStatus,
      );
      inserted += 1;
    }
  }

  return { inserted, updated, skippedPreExisting };
}
