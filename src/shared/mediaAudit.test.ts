import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFaultLayer,
  countryToFlag,
  deriveAuditStatus,
  normalizeAuditTitle,
  shouldSkipProbeCooldown,
} from './mediaAudit.ts';

test('deriveAuditStatus enforces honest 8-state separation without confusing websites with working streams', () => {
  assert.equal(
    deriveAuditStatus({
      playbackKind: 'external',
      sourceUrl: 'https://example.com',
      officialWebsiteStatus: 'reachable',
      streamHealth: 'verified',
    }),
    'OFFICIAL_WEBSITE_AVAILABLE',
  );
  assert.equal(
    deriveAuditStatus({
      playbackKind: 'hls',
      playbackUrl: 'https://cdn.example/live.m3u8',
      streamHealth: 'verified',
      lastVerifiedAt: null,
    }),
    'UNDER_INVESTIGATION',
  );
  assert.equal(
    deriveAuditStatus({
      playbackKind: 'hls',
      playbackUrl: 'https://cdn.example/live.m3u8',
      streamHealth: 'verified',
      lastVerifiedAt: '2026-12-27T10:00:00.000Z',
    }),
    'VERIFIED_WORKING',
  );
  assert.equal(
    deriveAuditStatus({
      playbackKind: 'hls',
      playbackUrl: 'https://cdn.example/live.m3u8',
      streamHealth: 'failed',
      httpStatus: 404,
    }),
    'OFFLINE',
  );
  assert.equal(
    deriveAuditStatus({
      playbackKind: 'hls',
      playbackUrl: 'https://cdn.example/live.m3u8',
      streamHealth: 'failed',
      httpStatus: 403,
    }),
    'EXTERNAL_PLAYER_REQUIRED',
  );
  assert.equal(
    deriveAuditStatus({
      playbackKind: 'hls',
      playbackUrl: 'https://cdn.example/live.m3u8',
      streamHealth: 'intermittent',
    }),
    'TEMPORARILY_UNAVAILABLE',
  );
  assert.equal(
    deriveAuditStatus({
      playbackKind: 'hls',
      playbackUrl: 'https://cdn.example/live.m3u8',
      streamHealth: 'failed',
      failureReason: 'Invalid MPEG-TS payload',
    }),
    'STREAM_ERROR',
  );
  assert.equal(
    deriveAuditStatus({
      duplicateOfId: 'uni-canonical-1',
    }),
    'DUPLICATE',
  );
});

test('classifyFaultLayer distinguishes browser, database, internet, and external broadcaster failures', () => {
  assert.equal(classifyFaultLayer({ isOfflineNavigator: true }), 'internet_connectivity');
  assert.equal(classifyFaultLayer({ embedAllowed: false }), 'browser_embed_restriction');
  assert.equal(classifyFaultLayer({ httpStatus: 403 }), 'browser_embed_restriction');
  assert.equal(classifyFaultLayer({ errorMessage: 'SQLite constraint failed' }), 'database');
  assert.equal(classifyFaultLayer({ errorMessage: 'CORS policy blocked stream' }), 'browser_embed_restriction');
  assert.equal(classifyFaultLayer({ httpStatus: 503 }), 'external_broadcaster');
  assert.equal(classifyFaultLayer({ errorMessage: 'AbortError: timeout' }), 'external_broadcaster');
});

test('normalizeAuditTitle strips resolution and noise tags for accurate duplicate detection', () => {
  assert.equal(normalizeAuditTitle('Al Jazeera English (1080p) [HD]'), 'al jazeera english');
  assert.equal(normalizeAuditTitle('SSBC TV Official Stream Live'), 'ssbc tv');
});

test('shouldSkipProbeCooldown applies exponential backoff without hammering unavailable providers', () => {
  const now = Date.parse('2026-12-27T12:00:00.000Z');
  assert.equal(shouldSkipProbeCooldown('2026-12-27T11:55:00.000Z', 1, now), true);
  assert.equal(shouldSkipProbeCooldown('2026-12-27T11:40:00.000Z', 1, now), false);
  assert.equal(shouldSkipProbeCooldown('2026-12-27T11:40:00.000Z', 3, now), true); // 60m cooldown
  assert.equal(shouldSkipProbeCooldown(null, 5, now), false);
});

test('countryToFlag resolves known countries and falls back gracefully', () => {
  assert.equal(countryToFlag('South Sudan'), '🇸🇸');
  assert.equal(countryToFlag('Egypt'), '🇪🇬');
  assert.equal(countryToFlag('Unknownlandia'), '🌍');
});
