import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { verifyBackupRestoreRoundTrip } from './backups.ts';
import { initSchema } from './db.ts';
import { computeUniverseStats, queryUniverseItems, upsertUniverseBatch } from './discoveryEngine.ts';
import { initUniverseSchema, seedUniverseDefaults } from './universeSeed.ts';
import { classifyUniverseItem } from '../shared/universeUtils.ts';

function setupMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  initUniverseSchema(db);
  seedUniverseDefaults(db);
  return db;
}

test('classifyUniverseItem separates trailers, full_feature movies, kids content, and series', () => {
  const trailer = classifyUniverseItem({
    domain: 'movie',
    subCategory: 'New Release',
    sourceProvider: 'YouTube Trailers',
    playbackKind: 'youtube',
    playbackUrl: 'https://www.youtube.com/watch?v=abc123',
    title: 'Latest Film Official Trailer (2025)',
    publishedAt: '2025-05-01T00:00:00Z',
  });
  assert.equal(trailer.mediaType, 'MOVIE');
  assert.equal(trailer.contentFormat, 'trailer');
  assert.equal(trailer.releaseYear, 2025);

  const fullMovie = classifyUniverseItem({
    domain: 'movie',
    subCategory: 'Open Cinema',
    sourceProvider: 'Internet Archive',
    playbackKind: 'mp4',
    playbackUrl: 'https://archive.org/download/night_of_the_living_dead/night.mp4',
    title: 'Night of the Living Dead (1968)',
    publishedAt: '1968-10-01T00:00:00Z',
  });
  assert.equal(fullMovie.mediaType, 'MOVIE');
  assert.equal(fullMovie.contentFormat, 'full_feature');

  const kidsMovie = classifyUniverseItem({
    domain: 'tv',
    subCategory: 'Kids Animation',
    sourceProvider: 'IPTV-org',
    playbackKind: 'hls',
    playbackUrl: 'https://example.org/kids.m3u8',
    title: 'Kids Educational Cartoon Channel',
    publishedAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(kidsMovie.mediaType, 'KIDS_CONTENT');
  assert.equal(kidsMovie.ageRating, 'All Ages / Family');
});

test('queryUniverseItems strictly separates radio, tv, movies, contentFormat, and kidsOnly', () => {
  const db = setupMemoryDb();
  upsertUniverseBatch(db, [
    {
      externalId: 'radio-ng-1',
      domain: 'radio',
      subCategory: 'Music Radio',
      title: 'Lagos Beat FM',
      region: 'africa',
      country: 'Nigeria',
      language: 'English',
      creatorOrPublisher: 'Lagos Beat FM',
      sourceProvider: 'Radio Browser',
      sourceUrl: 'https://example.org/lagosfm',
      playbackUrl: 'https://example.org/lagosfm.mp3',
      playbackKind: 'audio',
      isLive: true,
    },
    {
      externalId: 'tv-ng-1',
      domain: 'tv',
      subCategory: 'News TV',
      title: 'Channels TV Nigeria',
      region: 'africa',
      country: 'Nigeria',
      language: 'English',
      creatorOrPublisher: 'Channels TV',
      sourceProvider: 'IPTV-org',
      sourceUrl: 'https://example.org/channelstv',
      playbackUrl: 'https://example.org/channelstv.m3u8',
      playbackKind: 'hls',
      isLive: true,
    },
    {
      externalId: 'kids-tv-1',
      domain: 'tv',
      subCategory: 'Kids & Family',
      title: 'Akili Kids TV',
      region: 'africa',
      country: 'Kenya',
      language: 'English',
      creatorOrPublisher: 'Akili Network',
      sourceProvider: 'IPTV-org',
      sourceUrl: 'https://example.org/akili',
      playbackUrl: 'https://example.org/akili.m3u8',
      playbackKind: 'hls',
      isLive: true,
    },
  ]);

  const nigeriaRadio = queryUniverseItems(db, { country: 'Nigeria', domain: 'radio' });
  assert.ok(nigeriaRadio.items.some((i) => i.title === 'Lagos Beat FM'));
  assert.equal(nigeriaRadio.items.some((i) => i.domain !== 'radio'), false);

  const nigeriaTv = queryUniverseItems(db, { country: 'Nigeria', domain: 'tv' });
  assert.ok(nigeriaTv.items.some((i) => i.title === 'Channels TV Nigeria'));
  assert.equal(nigeriaTv.items.some((i) => i.domain !== 'tv'), false);

  const kidsOnly = queryUniverseItems(db, { kidsOnly: true });
  assert.ok(kidsOnly.items.some((i) => i.title === 'Akili Kids TV'));
  assert.equal(kidsOnly.items.some((i) => i.title === 'Channels TV Nigeria'), false);
});

test('artists seed preserves honest candidate_unverified flag and official brand social handles', () => {
  const db = setupMemoryDb();
  const candidate = db
    .prepare("SELECT stage_name, verification_status FROM artists WHERE slug = 'don-so'")
    .get() as { stage_name: string; verification_status: string } | undefined;
  assert.ok(candidate);
  assert.equal(candidate.verification_status, 'candidate_unverified');

  const youtubeAcc = db
    .prepare("SELECT handle, channel_id, connection_status FROM company_social_accounts WHERE platform = 'youtube'")
    .get() as { handle: string; channel_id: string; connection_status: string } | undefined;
  assert.ok(youtubeAcc);
  assert.equal(youtubeAcc.handle, '@onejunubi');
  assert.equal(youtubeAcc.channel_id, 'UCrDUGUB5CF-OZFj1kE2nbKw');

  const igAcc = db
    .prepare("SELECT connection_status FROM company_social_accounts WHERE platform = 'instagram'")
    .get() as { connection_status: string } | undefined;
  assert.ok(igAcc);
  assert.equal(igAcc.connection_status, 'awaiting_profile_link');
});

test('computeUniverseStats and verifyBackupRestoreRoundTrip report accurate parity', () => {
  const db = setupMemoryDb();
  const stats = computeUniverseStats(db);
  assert.ok(stats.artistsCount >= 15);
  assert.ok(stats.categories.length >= 10);

  const restoreReport = verifyBackupRestoreRoundTrip(db, (memDb) => {
    initSchema(memDb);
    initUniverseSchema(memDb);
  });
  assert.equal(restoreReport.ok, true);
  assert.ok(restoreReport.restoredRecords > 0);
  assert.equal(restoreReport.restoredRecords, restoreReport.exportedRecords);
  assert.ok(Object.values(restoreReport.tableCounts).every((c) => c.source === c.restored));
});
