import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DISCOVERY_DIRECTORIES_NOTES,
  SOUTH_SUDAN_DIRECTORY,
  SOUTH_SUDAN_SECTIONS,
  getSouthSudanSummaryCounts,
} from './southSudanDirectory';

describe('southSudanDirectory', () => {
  it('defines all 8 required South Sudan media sections with real entries', () => {
    assert.equal(SOUTH_SUDAN_SECTIONS.length, 8);
    const counts = getSouthSudanSummaryCounts();
    for (const sec of SOUTH_SUDAN_SECTIONS) {
      assert.ok(counts.bySection[sec.id] >= 1, `Section ${sec.id} should not be empty`);
    }
    assert.ok(counts.total >= 30);
  });

  it('has unique IDs and includes every requested priority TV & radio broadcaster', () => {
    const ids = new Set<string>();
    for (const e of SOUTH_SUDAN_DIRECTORY) {
      assert.ok(!ids.has(e.id), `Duplicate ID: ${e.id}`);
      ids.add(e.id);
    }

    const joinedNames = SOUTH_SUDAN_DIRECTORY.map((e) => e.name.toLowerCase()).join(' | ');
    const required = [
      'ssbc',
      'south sudan global tv',
      'south sudan air tv',
      'south sudan media tv',
      'juba echo tv',
      'al samra tv',
      'eye radio',
      'radio miraya',
      'radio maria',
      'capital fm',
      'city fm',
      'kiss fm',
      'urban fm',
      'nile fm',
      'radio jonglei',
      'rumbek fm',
      'kondial fm',
    ];
    for (const name of required) {
      assert.ok(joinedNames.includes(name), `Missing required broadcaster: ${name}`);
    }
  });

  it('enforces honest playback status rules on every record', () => {
    for (const e of SOUTH_SUDAN_DIRECTORY) {
      if (e.playbackMode === 'direct_audio') {
        assert.equal(e.auditStatus, 'VERIFIED_WORKING', `${e.id} direct_audio must be VERIFIED_WORKING`);
        assert.ok(
          e.streamUrl.startsWith('https://') || e.streamUrl.startsWith('/assets/'),
          `${e.id} streamUrl must be safe HTTPS or local asset`,
        );
      }
      if (e.playbackMode === 'unavailable') {
        assert.notEqual(
          e.auditStatus,
          'VERIFIED_WORKING',
          `${e.id} unavailable must never be marked VERIFIED_WORKING`,
        );
      }
      if (e.officialWebsite) {
        assert.ok(e.officialWebsite.startsWith('https://'), `${e.id} officialWebsite must use HTTPS`);
      }
    }
    assert.ok(DISCOVERY_DIRECTORIES_NOTES.length >= 6);
  });
});
