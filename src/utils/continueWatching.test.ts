import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaItem } from '../shared/types.ts';
import {
  buildContinueWatchingEntry,
  computeProgressPercent,
  continueWatchingToMediaItem,
  formatResumeTime,
  isResumableMedia,
  mergeContinueWatchingLists,
  removeFromContinueWatchingList,
  upsertContinueWatchingList,
} from './continueWatching.ts';

function makeMedia(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: 'mov-tears-of-steel',
    title: 'Tears of Steel',
    titleAr: 'دموع الفولاذ',
    category: 'movie',
    region: 'international',
    country: 'Netherlands',
    countryAr: 'هولندا',
    language: 'English',
    artistOrHost: 'Blender Foundation',
    description: 'Open sci-fi short film.',
    descriptionAr: 'فيلم خيال علمي مفتوح المصدر.',
    streamUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
    fallbackUrl: 'https://mango.blender.org/',
    youtubeId: '',
    playbackKind: 'mp4',
    providerName: 'Blender Foundation',
    isLive: false,
    isVip: false,
    isFeatured: false,
    isActive: true,
    viewsCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    thumbnailUrl: 'https://example.com/poster.png',
    ...overrides,
  };
}

test('isResumableMedia strictly excludes live TV, live radio, events, and external portals', () => {
  assert.equal(isResumableMedia(makeMedia({ category: 'movie', isLive: false, playbackKind: 'mp4' })), true);
  assert.equal(isResumableMedia(makeMedia({ category: 'series', isLive: false, playbackKind: 'hls' })), true);
  assert.equal(isResumableMedia(makeMedia({ category: 'youtube_video', isLive: false, playbackKind: 'youtube' })), true);
  assert.equal(isResumableMedia(makeMedia({ category: 'podcast', isLive: false, playbackKind: 'audio' })), true);

  assert.equal(isResumableMedia(makeMedia({ category: 'tv', isLive: true, playbackKind: 'hls' })), false);
  assert.equal(isResumableMedia(makeMedia({ category: 'tv', isLive: false, playbackKind: 'hls' })), false);
  assert.equal(isResumableMedia(makeMedia({ category: 'radio', isLive: true, playbackKind: 'audio' })), false);
  assert.equal(isResumableMedia(makeMedia({ category: 'radio', isLive: false, playbackKind: 'audio' })), false);
  assert.equal(isResumableMedia(makeMedia({ category: 'event', isLive: false, playbackKind: 'hls' })), false);
  assert.equal(isResumableMedia(makeMedia({ category: 'movie', isLive: false, playbackKind: 'external' })), false);
  assert.equal(isResumableMedia(makeMedia({ category: 'sports', isLive: true, playbackKind: 'hls' })), false);
  assert.equal(isResumableMedia(null), false);
});

test('formatResumeTime formats seconds, minutes, and hours cleanly', () => {
  assert.equal(formatResumeTime(0), '0:00');
  assert.equal(formatResumeTime(45), '0:45');
  assert.equal(formatResumeTime(125), '2:05');
  assert.equal(formatResumeTime(3661), '1:01:01');
  assert.equal(formatResumeTime(-10), '0:00');
});

test('buildContinueWatchingEntry skips under 5 seconds and completed >= 95%', () => {
  const movie = makeMedia();
  assert.equal(buildContinueWatchingEntry(movie, 4, 734), null);
  assert.equal(buildContinueWatchingEntry(movie, 700, 734), null); // 95%
  assert.equal(buildContinueWatchingEntry(makeMedia({ isLive: true, category: 'tv' }), 60, 0), null);

  const entry = buildContinueWatchingEntry(movie, 120, 600, '2026-12-29T08:00:00.000Z');
  assert.ok(entry);
  assert.equal(entry.mediaId, 'mov-tears-of-steel');
  assert.equal(entry.progressSeconds, 120);
  assert.equal(entry.durationSeconds, 600);
  assert.equal(entry.percent, 20);
  assert.equal(entry.thumbnailUrl, 'https://example.com/poster.png');

  const back = continueWatchingToMediaItem(entry);
  assert.equal(back.id, movie.id);
  assert.equal(back.isLive, false);
  assert.equal(back.thumbnailUrl, movie.thumbnailUrl);
});

test('upsert, remove, and merge Continue Watching lists behave deterministically', () => {
  const movie = makeMedia();
  const series = makeMedia({ id: 'ser-cosmos-open', title: 'Cosmos', category: 'series' });

  let list = upsertContinueWatchingList([], movie, 60, 600, '2026-12-29T08:00:00.000Z');
  assert.equal(list.length, 1);

  // Live TV is ignored
  list = upsertContinueWatchingList(list, makeMedia({ id: 'tv-aje-live', category: 'tv', isLive: true }), 90, 0);
  assert.equal(list.length, 1);

  // Newer item moves to top
  list = upsertContinueWatchingList(list, series, 180, 1200, '2026-12-29T08:05:00.000Z');
  assert.equal(list[0].mediaId, 'ser-cosmos-open');
  assert.equal(list.length, 2);

  // Completing removes it automatically
  list = upsertContinueWatchingList(list, movie, 580, 600, '2026-12-29T08:10:00.000Z');
  assert.equal(list.length, 1);
  assert.equal(list[0].mediaId, 'ser-cosmos-open');

  // Remove works
  assert.equal(removeFromContinueWatchingList(list, 'ser-cosmos-open').length, 0);

  // Merge keeps newest timestamp per mediaId
  const olderServer = buildContinueWatchingEntry(movie, 45, 600, '2026-12-29T07:00:00.000Z')!;
  const newerLocal = buildContinueWatchingEntry(movie, 145, 600, '2026-12-29T09:00:00.000Z')!;
  const merged = mergeContinueWatchingLists([olderServer], [newerLocal]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].progressSeconds, 145);
  assert.equal(computeProgressPercent(145, 600), 24);
});
