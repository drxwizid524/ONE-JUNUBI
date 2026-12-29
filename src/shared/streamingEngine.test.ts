import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildQualityOptions,
  createOptimalHlsConfig,
  detectStreamFormat,
  extractOriginSafe,
  formatBitrateLabel,
  formatDurationCompact,
  formatFrameRateLabel,
  formatVideoRangeLabel,
  getReconnectBackoffMs,
  getResolutionTierLabel,
  isSlowStartup,
  pickDataSaverCapLevel,
} from './streamingEngine.ts';

describe('streamingEngine', () => {
  it('detects HLS, DASH, MP4, audio, YouTube and external formats honestly', () => {
    assert.equal(detectStreamFormat('https://cdn.example.com/live/index.m3u8'), 'hls');
    assert.equal(detectStreamFormat('https://cdn.example.com/live/manifest.mpd?token=abc'), 'dash');
    assert.equal(detectStreamFormat('https://cdn.example.com/live/stream.mp4'), 'mp4');
    assert.equal(detectStreamFormat('https://stream.example.com/radio.mp3'), 'audio');
    assert.equal(detectStreamFormat('https://www.youtube.com/watch?v=abc123'), 'youtube');
    assert.equal(detectStreamFormat('https://www.beinsports.com/ar-mena/', 'external'), 'external');
    assert.equal(detectStreamFormat(''), 'external');
  });

  it('formats bitrate cleanly distinguishing kbps and Mbps', () => {
    assert.equal(formatBitrateLabel(0), '');
    assert.equal(formatBitrateLabel(884_428), '884 kbps');
    assert.equal(formatBitrateLabel(3_220_800), '3.22 Mbps');
    assert.equal(formatBitrateLabel(12_500_000), '12.5 Mbps');
  });

  it('maps real resolution tiers without inventing absent levels', () => {
    assert.equal(getResolutionTierLabel(2160), '2160p 4K UHD');
    assert.equal(getResolutionTierLabel(1440), '1440p QHD');
    assert.equal(getResolutionTierLabel(1080), '1080p Full HD');
    assert.equal(getResolutionTierLabel(720), '720p HD');
    assert.equal(getResolutionTierLabel(576), '576p SD');
    assert.equal(getResolutionTierLabel(360), '360p');
    assert.equal(getResolutionTierLabel(144), '144p');
    assert.equal(getResolutionTierLabel(0), '');
  });

  it('deduplicates dual-CDN HLS variants, sorts highest to lowest, and keeps only real levels', () => {
    const levels = [
      { height: 360, bitrate: 673_025 },
      { height: 360, bitrate: 673_025 }, // duplicate CDN rendition (e.g., France 24)
      { height: 720, bitrate: 3_343_260 },
      { height: 576, bitrate: 2_199_524 },
    ];
    const opts = buildQualityOptions(levels, 'Auto Quality');
    assert.equal(opts.length, 4); // Auto + 720p + 576p + 360p (no fake 1080p or 4K!)
    assert.equal(opts[0].isAuto, true);
    assert.equal(opts[1].resolutionLabel, '720p HD');
    assert.equal(opts[1].bitrateLabel, '3.34 Mbps');
    assert.equal(opts[2].resolutionLabel, '576p SD');
    assert.equal(opts[3].resolutionLabel, '360p');
  });

  it('handles audio-only HLS variants with bitrate only', () => {
    const opts = buildQualityOptions([{ bitrate: 128_000 }, { bitrate: 256_000 }]);
    assert.equal(opts.length, 3);
    assert.equal(opts[1].resolutionLabel, '');
    assert.equal(opts[1].bitrateLabel, '256 kbps');
    assert.equal(opts[1].label, '256 kbps');
  });

  it('caps Data-Saver Mode at <=480p or lowest available level without restart', () => {
    const multi = [
      { height: 360, bitrate: 985_000 },
      { height: 480, bitrate: 1_249_000 },
      { height: 720, bitrate: 2_727_000 },
      { height: 1080, bitrate: 6_324_000 },
    ];
    assert.equal(pickDataSaverCapLevel(multi), 1); // 480p

    const highOnly = [
      { height: 576, bitrate: 2_100_000 },
      { height: 720, bitrate: 3_300_000 },
    ];
    assert.equal(pickDataSaverCapLevel(highOnly), 0); // lowest available (576p)
    assert.equal(pickDataSaverCapLevel([]), -1);
  });

  it('computes capped reconnect backoff and optimal non-LL-HLS config', () => {
    assert.equal(getReconnectBackoffMs(0), 700);
    assert.equal(getReconnectBackoffMs(1), 1500);
    assert.equal(getReconnectBackoffMs(2), 3000);
    assert.equal(getReconnectBackoffMs(10), 5000);

    const standardCfg = createOptimalHlsConfig(false);
    assert.equal(standardCfg.lowLatencyMode, false);
    assert.equal(standardCfg.startLevel, -1);
    assert.ok(standardCfg.manifestLoadingMaxRetry >= 3);

    const saverCfg = createOptimalHlsConfig(true);
    assert.equal(saverCfg.startLevel, 0);
    assert.ok(saverCfg.maxBufferLength < standardCfg.maxBufferLength);
  });

  it('identifies slow startups, formats durations compactly, and extracts safe origins', () => {
    assert.equal(isSlowStartup(2400), false);
    assert.equal(isSlowStartup(4000), true);
    assert.equal(formatDurationCompact(420), '420ms');
    assert.equal(formatDurationCompact(2450), '2.5s');
    assert.equal(formatDurationCompact(null), '—');
    assert.equal(extractOriginSafe('https://bein-xtra-bein.amagi.tv/playlist.m3u8'), 'https://bein-xtra-bein.amagi.tv');
    assert.equal(extractOriginSafe('javascript:alert(1)'), '');
  });

  it('formats frame rate and video dynamic range honestly only when provided by manifest', () => {
    assert.equal(formatFrameRateLabel(0), '');
    assert.equal(formatFrameRateLabel(undefined), '');
    assert.equal(formatFrameRateLabel(50), '50 fps');
    assert.equal(formatFrameRateLabel(60), '60 fps');
    assert.equal(formatFrameRateLabel(29.97), '29.97 fps');
    assert.equal(formatVideoRangeLabel(''), '');
    assert.equal(formatVideoRangeLabel('SDR'), 'SDR');
    assert.equal(formatVideoRangeLabel('PQ'), 'HDR10');
    assert.equal(formatVideoRangeLabel('HLG'), 'HLG HDR');
    const hdrOpts = buildQualityOptions([{ height: 2160, bitrate: 15_000_000, frameRate: 50, videoRange: 'HLG' }]);
    assert.equal(hdrOpts[1].resolutionLabel, '2160p 4K UHD');
    assert.equal(hdrOpts[1].frameRateLabel, '50 fps');
    assert.equal(hdrOpts[1].videoRangeLabel, 'HLG HDR');
    const plainOpts = buildQualityOptions([{ height: 720, bitrate: 2_500_000 }]);
    assert.equal(plainOpts[1].frameRateLabel, '');
    assert.equal(plainOpts[1].videoRangeLabel, '');
  });
});
