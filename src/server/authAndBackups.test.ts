import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRecoveryCode,
  hashPassword,
  hashRecoveryCode,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './auth.ts';
import { getDb } from './db.ts';
import { buildBackupArchive, runDatabaseIntegrityCheck } from './backups.ts';

test('scrypt password hashing verifies matching password and rejects wrong password', () => {
  const { salt, hash } = hashPassword('JunubiStrongPass!2026');
  assert.equal(verifyPassword('JunubiStrongPass!2026', salt, hash), true);
  assert.equal(verifyPassword('wrong-password', salt, hash), false);
});

test('recovery code generation and SHA-256 hashing work deterministically', () => {
  const code = generateRecoveryCode();
  assert.match(code, /^OJ-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
  assert.equal(hashRecoveryCode(code), hashRecoveryCode(code.toLowerCase()));
});

test('HMAC session token signs and verifies claims, rejecting tampered tokens', () => {
  const token = signSessionToken('usr-123', 'owner', 60);
  const claims = verifySessionToken(token);
  assert.ok(claims);
  assert.equal(claims?.uid, 'usr-123');
  assert.equal(claims?.role, 'owner');

  const tampered = `${token.slice(0, -2)}xx`;
  assert.equal(verifySessionToken(tampered), null);
});

test('SQLite database initializes cleanly and passes integrity check', () => {
  const db = getDb();
  const report = runDatabaseIntegrityCheck(db);
  assert.equal(report.sqliteIntegrity, 'ok');
  assert.equal(report.orphanedRecords, 0);
  assert.ok(report.counts.mediaItems >= 15);

  const archive = buildBackupArchive(db, 'unit-test');
  assert.equal(archive.platform, 'ONE_JUNUBI');
  assert.equal(archive.sha256.length, 64);
  assert.ok(archive.recordCount >= 15);
  assert.ok(Array.isArray(archive.tables.sports_standings));

  const companyRow = db.prepare("SELECT value_json FROM kv_settings WHERE key = 'company_info'").get() as
    | { value_json: string }
    | undefined;
  assert.ok(companyRow);
  const company = JSON.parse(companyRow.value_json) as {
    headquarters: string;
    contactEmail: string;
    contactPhone?: string;
  };
  assert.equal(company.headquarters, 'Cairo, Egypt');
  assert.equal(company.contactEmail, 'onejunubi.2020@gmail.com');
  assert.equal(company.contactPhone, '+20 114 948 3721');
});
