import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeUniverseDedupeKey,
  determineUniversePlayback,
  inferRegionFromCountry,
  normalizeCountryName,
  parseRssOrAtomXml,
  universeItemToMediaItem,
} from './universeUtils.ts';
import type { UniverseItem } from './types.ts';

test('parseRssOrAtomXml extracts sanitized entries and skips unsafe links', () => {
  const sampleXml = `
    <rss version="2.0">
      <channel>
        <item>
          <title>Juba Renewable Summit &amp; Tech Expo</title>
          <link>https://www.radiotamazuj.org/en/news/juba-tech</link>
          <description><![CDATA[<p>Leaders gather in <b>Juba</b> for regional connectivity.</p>]]></description>
          <pubDate>Thu, 25 Dec 2026 12:00:00 GMT</pubDate>
          <author>Tamazuj Desk</author>
        </item>
        <item>
          <title>Unsafe Link Item</title>
          <link>javascript:alert(1)</link>
          <description>Should be dropped cleanly</description>
        </item>
      </channel>
    </rss>
  `;
  const parsed = parseRssOrAtomXml(sampleXml);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Juba Renewable Summit & Tech Expo');
  assert.equal(parsed[0].summary, 'Leaders gather in Juba for regional connectivity.');
  assert.equal(parsed[0].author, 'Tamazuj Desk');
});

test('determineUniversePlayback never marks unavailable or failed streams as playable', () => {
  const noStream = determineUniversePlayback({ playbackUrl: '', playbackKind: 'external' });
  assert.equal(noStream.isPlayable, false);
  assert.equal(noStream.playbackKind, 'external');

  const failedStream = determineUniversePlayback({
    playbackUrl: 'https://example.com/live.m3u8',
    playbackKind: 'hls',
    streamHealth: 'failed',
  });
  assert.equal(failedStream.isPlayable, false);
  assert.equal(failedStream.streamHealth, 'failed');

  const failedWithYtFallback = determineUniversePlayback({
    playbackUrl: 'https://example.com/dead.m3u8',
    youtubeId: 'gCNeDWCI0vo',
    playbackKind: 'hls',
    streamHealth: 'failed',
  });
  assert.equal(failedWithYtFallback.isPlayable, true);
  assert.equal(failedWithYtFallback.playbackKind, 'youtube');
  assert.equal(failedWithYtFallback.streamHealth, 'verified');

  const validYt = determineUniversePlayback({
    playbackUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  });
  assert.equal(validYt.isPlayable, true);
  assert.equal(validYt.playbackKind, 'youtube');
});

test('computeUniverseDedupeKey normalizes protocol and trailing slashes consistently', () => {
  const a = computeUniverseDedupeKey('news', 'African Football Cup Highlights!', 'https://www.bbc.com/sport/football/');
  const b = computeUniverseDedupeKey('news', 'african football cup highlights', 'http://bbc.com/sport/football');
  assert.equal(a, b);
});

test('inferRegionFromCountry and normalizeCountryName map ISO codes and world regions accurately', () => {
  assert.equal(normalizeCountryName('CL'), 'Chile');
  assert.equal(normalizeCountryName('The United Kingdom Of Great Britain And Northern Ireland'), 'United Kingdom');
  assert.equal(normalizeCountryName('The Sudan'), 'Sudan');
  assert.equal(inferRegionFromCountry('SS'), 'south_sudan');
  assert.equal(inferRegionFromCountry('SD'), 'arabic');
  assert.equal(inferRegionFromCountry('CL'), 'south_america');
  assert.equal(inferRegionFromCountry('PL'), 'europe');
  assert.equal(inferRegionFromCountry('TH'), 'asia');
  assert.equal(inferRegionFromCountry('South Sudan'), 'south_sudan');
  assert.equal(inferRegionFromCountry('Uganda'), 'africa');
  assert.equal(inferRegionFromCountry('Egypt'), 'arabic');
  assert.equal(inferRegionFromCountry('Germany'), 'europe');
  assert.equal(inferRegionFromCountry('India'), 'asia');
  assert.equal(inferRegionFromCountry('United States'), 'north_america');
  assert.equal(inferRegionFromCountry('Brazil'), 'south_america');
  assert.equal(inferRegionFromCountry('Australia'), 'oceania');
});

test('universeItemToMediaItem strips streamUrl when item is not directly playable', () => {
  const item: UniverseItem = {
    id: 'uni-1',
    externalId: 'ext-1',
    dedupHash: 'h1',
    domain: 'news',
    subCategory: 'breaking',
    title: 'Global News Report',
    titleAr: 'تقرير إخباري',
    summary: 'Summary text',
    summaryAr: 'ملخص',
    region: 'international',
    country: 'United Kingdom',
    countryAr: 'المملكة المتحدة',
    language: 'English',
    creatorOrPublisher: 'BBC News',
    sourceProvider: 'BBC RSS',
    sourceUrl: 'https://www.bbc.com/news/world',
    playbackUrl: '',
    youtubeId: '',
    playbackKind: 'external',
    isPlayable: false,
    isLive: false,
    streamHealth: 'external_only',
    thumbnailUrl: '',
    publishedAt: '2026-12-25T00:00:00.000Z',
    eventDate: '',
    locationText: '',
    watchProviders: ['BBC Official'],
    metricLabel: 'Published',
    metricValue: null,
    isTrending: false,
    isFeatured: false,
    isApproved: true,
    isActive: true,
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:00.000Z',
  };
  const bridged = universeItemToMediaItem(item);
  assert.equal(bridged.streamUrl, '');
  assert.equal(bridged.playbackKind, 'external');
  assert.equal(bridged.fallbackUrl, 'https://www.bbc.com/news/world');
});
