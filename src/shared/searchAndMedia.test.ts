import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedSearchResults,
  buildYouTubeEmbedUrl,
  derivePermissionStatus,
  extractYouTubeId,
  inferPlaybackKind,
  isSafeHttpUrl,
  matchesSearchTerm,
} from './searchAndMedia.ts';
import type { CommunityPage, MediaItem, PublicCreator } from './types.ts';

test('isSafeHttpUrl blocks javascript and data URLs while permitting https and local uploads', () => {
  assert.equal(isSafeHttpUrl('https://example.com/stream.m3u8'), true);
  assert.equal(isSafeHttpUrl('http://stream.radio.org/live'), true);
  assert.equal(isSafeHttpUrl('/uploads/photo.png'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl(''), false);
});

test('extractYouTubeId and buildYouTubeEmbedUrl handle standard, short, and embed URLs', () => {
  assert.equal(extractYouTubeId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=M7lc1UVf-VE'), 'M7lc1UVf-VE');
  assert.equal(extractYouTubeId('https://youtu.be/aqz-KE-bpKQ'), 'aqz-KE-bpKQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/embed/YE7VzlLtp-4'), 'YE7VzlLtp-4');
  assert.equal(extractYouTubeId('not-a-valid-id'), '');

  const embed = buildYouTubeEmbedUrl('https://youtu.be/aqz-KE-bpKQ', false);
  assert.match(embed, /^https:\/\/www\.youtube-nocookie\.com\/embed\/aqz-KE-bpKQ\?/);
  assert.match(embed, /autoplay=0/);
});

test('inferPlaybackKind prioritizes direct HLS/MP4/audio streams over fallback youtubeId', () => {
  assert.equal(inferPlaybackKind('https://live.example.com/index.m3u8', 'tv', 'gCNeDWCI0vo'), 'hls');
  assert.equal(inferPlaybackKind('https://cdn.example.com/movie.mp4', 'movie', 'aqz-KE-bpKQ'), 'mp4');
  assert.equal(inferPlaybackKind('https://ice1.somafm.com/groovesalad-128-mp3', 'radio'), 'audio');
  assert.equal(inferPlaybackKind('', 'youtube_video', 'aqz-KE-bpKQ'), 'youtube');
  assert.equal(inferPlaybackKind('', 'tv', ''), 'external');
});

test('derivePermissionStatus returns honest PLAYABLE, EMBEDDABLE, LICENSED, and DISCOVERABLE labels', () => {
  assert.equal(
    derivePermissionStatus({ playbackKind: 'hls', isPlayable: true, streamUrl: 'https://a.test/live.m3u8' }),
    'PLAYABLE',
  );
  assert.equal(
    derivePermissionStatus({ playbackKind: 'youtube', isPlayable: true, youtubeId: 'gCNeDWCI0vo' }),
    'EMBEDDABLE',
  );
  assert.equal(
    derivePermissionStatus({ playbackKind: 'external', isPlayable: false, watchProviders: ['Licensed Official Portal'] }),
    'LICENSED',
  );
  assert.equal(
    derivePermissionStatus({ playbackKind: 'external', isPlayable: false, streamHealth: 'failed' }),
    'DISCOVERABLE',
  );
});

test('matchesSearchTerm tolerates minor typos across titles and countries', () => {
  assert.equal(matchesSearchTerm('Jazera', 'Al Jazeera English', 'Qatar'), true);
  assert.equal(matchesSearchTerm('Sudn', 'Eye Radio Juba', 'South Sudan'), true);
  assert.equal(matchesSearchTerm('UnrelatedQuery', 'Al Jazeera English', 'Qatar'), false);
});

test('buildUnifiedSearchResults spans all 15 discovery dimensions from actual data only', () => {
  const sampleMedia: MediaItem[] = [
    {
      id: 'tv-1',
      title: 'Al Jazeera English',
      titleAr: 'الجزيرة الإنجليزية',
      category: 'tv',
      region: 'arabic',
      country: 'Qatar',
      countryAr: 'قطر',
      language: 'English',
      artistOrHost: 'Al Jazeera Media Network',
      description: 'Global news broadcast',
      descriptionAr: 'بث إخباري عالمي',
      streamUrl: 'https://live-hls-apps-aje-v3-fa.getaj.net/AJE/index.m3u8',
      fallbackUrl: 'https://www.aljazeera.com/live',
      youtubeId: 'gCNeDWCI0vo',
      playbackKind: 'hls',
      providerName: 'Al Jazeera',
      isLive: true,
      isVip: false,
      isFeatured: true,
      isActive: true,
      viewsCount: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'rad-1',
      title: 'Eye Radio Juba',
      titleAr: 'راديو آي جوبا',
      category: 'radio',
      region: 'south_sudan',
      country: 'South Sudan',
      countryAr: 'جنوب السودان',
      language: 'English / Arabic',
      artistOrHost: 'Eye Radio 98.6 FM',
      description: 'Juba live radio',
      descriptionAr: 'إذاعة جوبا المباشرة',
      streamUrl: 'https://example.com/eyeradio.mp3',
      fallbackUrl: 'https://www.eyeradio.org',
      youtubeId: '',
      playbackKind: 'audio',
      providerName: 'Eye Radio',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: true,
      viewsCount: 5,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'inactive-1',
      title: 'Hidden Channel',
      titleAr: 'قناة مخفية',
      category: 'tv',
      region: 'europe',
      country: 'France',
      countryAr: 'فرنسا',
      language: 'French',
      artistOrHost: 'Hidden Host',
      description: 'Should not appear',
      descriptionAr: '',
      streamUrl: 'https://example.com/hidden.m3u8',
      fallbackUrl: '',
      youtubeId: '',
      playbackKind: 'hls',
      providerName: 'Hidden',
      isLive: true,
      isVip: false,
      isFeatured: false,
      isActive: false,
      viewsCount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const creators: PublicCreator[] = [
    {
      id: 'u-1',
      username: 'juba_beats',
      displayName: 'Juba Studio Collective',
      role: 'creator',
      isVip: false,
      isPrivate: false,
      avatarUrl: '',
      bio: 'South Sudan music & film',
      country: 'South Sudan',
      followersCount: 1,
    },
  ];

  const pages: CommunityPage[] = [
    {
      id: 'p-1',
      slug: 'juba-arts',
      name: 'Juba Arts & Culture',
      nameAr: 'فنون وثقافة جوبا',
      category: 'Culture',
      region: 'south_sudan',
      country: 'South Sudan',
      description: 'Community hub in Juba',
      descriptionAr: 'مجتمع جوبا الثقافي',
      ownerId: 'u-1',
      isPrivate: false,
      isActive: true,
      followersCount: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const jubaSearch = buildUnifiedSearchResults({
    query: 'Juba',
    mediaItems: sampleMedia,
    creators,
    communityPages: pages,
  });

  assert.equal(jubaSearch.radioStations.length, 1);
  assert.equal(jubaSearch.tvChannels.length, 0);
  assert.equal(jubaSearch.creators.length, 1);
  assert.equal(jubaSearch.communityPages.length, 1);

  const typoSearch = buildUnifiedSearchResults({
    query: 'Jazera',
    mediaItems: sampleMedia,
    creators,
    communityPages: pages,
  });
  assert.equal(typoSearch.tvChannels.length, 1);

  const allSearch = buildUnifiedSearchResults({
    query: '',
    mediaItems: sampleMedia,
    creators,
    communityPages: pages,
  });
  // Inactive item must never be returned
  assert.equal(allSearch.tvChannels.length, 1);
  assert.equal(allSearch.countries.length, 2);
});
