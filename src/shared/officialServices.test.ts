import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEVICE_COMPATIBILITY_MATRIX,
  OFFICIAL_SERVICES,
  getConnectedServicesCount,
  getOfficialServiceById,
} from './officialServices.ts';

describe('officialServices registry', () => {
  it('includes beIN SPORTS, TOD, Shahid VIP, and honest Mini Sport investigation status', () => {
    const bein = getOfficialServiceById('svc-bein-sports');
    const tod = getOfficialServiceById('svc-tod');
    const shahid = getOfficialServiceById('svc-shahid-vip');
    const mini = getOfficialServiceById('svc-mini-sport');

    assert.ok(bein && bein.officialUrl.startsWith('https://www.beinsports.com/'));
    assert.equal(bein.drmProtected, true);
    assert.equal(bein.accessType, 'free_and_subscription');

    assert.ok(tod && tod.officialUrl === 'https://www.tod.tv/en');
    assert.equal(tod.accessType, 'subscription_required');
    assert.ok(tod.availabilityEn.includes('South Sudan') && tod.availabilityEn.includes('Egypt'));

    assert.ok(shahid && shahid.officialUrl === 'https://shahid.mbc.net/');
    assert.equal(shahid.accessType, 'free_and_subscription');

    // Never fabricate a fake Mini Sport broadcaster
    assert.ok(mini);
    assert.equal(mini.accessType, 'unverified_not_connected');
    assert.equal(mini.officialUrl, '');
    assert.equal(mini.canFilterInDirectory, false);
  });

  it('never assigns empty official URLs to connected services', () => {
    for (const svc of OFFICIAL_SERVICES) {
      if (svc.accessType !== 'unverified_not_connected') {
        assert.ok(svc.officialUrl.startsWith('https://'), `${svc.name} must use https officialUrl`);
      }
    }
    const counts = getConnectedServicesCount();
    assert.equal(counts.unverifiedRejected, 1);
    assert.ok(counts.connectedOrPortal >= 8);
    assert.ok(counts.subscriptionRequired >= 3);
  });

  it('covers all 13 requested Smart TV, desktop, mobile, and browser platforms', () => {
    assert.equal(DEVICE_COMPATIBILITY_MATRIX.length, 13);
    const names = DEVICE_COMPATIBILITY_MATRIX.map((d) => d.device);
    for (const expected of [
      'Samsung Smart TV',
      'LG Smart TV',
      'Sony Smart TV',
      'Hisense Smart TV',
      'TCL Smart TV',
      'Android TV',
      'Google TV',
      'Google Chromecast',
      'Windows Computers & Laptops',
      'Apple Mac Computers',
      'Android Phones & Tablets',
      'iPhone & iPad',
      'Other Supported Browsers & Devices',
    ]) {
      assert.ok(names.includes(expected), `Missing device: ${expected}`);
    }
  });
});
