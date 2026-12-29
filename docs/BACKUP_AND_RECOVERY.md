# ONE JUNUBI — 4-Layer Backup, Security & Recovery Guide

**Platform:** ONE JUNUBI Worldwide Media Platform  
**Headquarters:** Cairo, Egypt  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Official Contact:** `onejunubi.2020@gmail.com` | `+20 114 948 3721`

---

## 1. Architecture Overview (4 Complementary Layers)

ONE JUNUBI protects platform records, media directories, sports fixtures, community content, tickets, audit trails, and company settings using four complementary layers:

### Layer 1 — Automatic Database Snapshots
- **Scheduled snapshots:** Runs automatically at the interval configured in `settings.autoBackupIntervalHours` (default every 6 hours) via `createBackupSnapshot(db, 'system:scheduler', 'scheduled')`.
- **Pre-migration & boot protection:** Creates an automatic backup on startup when no recent snapshot exists (`auto` kind).
- **Pre-restore safety guard:** Every restore automatically captures a fresh `'restore'` snapshot beforehand unless explicitly skipped in memory tests.
- **Retention & Integrity:** Keeps the latest 25 snapshots under `data/backups/`, each hashed canonically with SHA-256 and recorded in `backup_logs`.
- **Failure Alerts:** Snapshot errors or integrity mismatches automatically generate entries in `backup_alerts` surfaced inside **Owner Studio → Backups & Integrity**.

### Layer 2 — Encrypted Cross-Device & Cloud Object Storage (`ONE_JUNUBI_ENC_V1`)
- **Manual Encrypted Export:** Accessible from **Owner Studio → Backups & Integrity** or `POST /api/owner/backups/export-encrypted`. Encrypts the entire JSON backup archive using **AES-256-GCM** with per-export random 16-byte `salt`, 12-byte `iv`, `scryptSync` key derivation (256-bit key), GCM `authTag`, and plaintext SHA-256 verification.
- **Automated S3-Compatible Cloud Uploads (`src/server/cloudBackup.ts`):** When `CLOUD_BACKUP_ENDPOINT`, `CLOUD_BACKUP_BUCKET`, `CLOUD_BACKUP_ACCESS_KEY_ID`, `CLOUD_BACKUP_SECRET_ACCESS_KEY`, and `BACKUP_ENCRYPTION_KEY` are configured in server secrets, the scheduler uploads encrypted `.ojenc` archives using AWS Signature V4 (`AWS4-HMAC-SHA256`), prunes old objects beyond `CLOUD_BACKUP_RETENTION_COUNT`, logs failures to `backup_alerts`, and exposes status at `GET /api/owner/backups/cloud-status`.
- **Restore & Remote Verification:** Use `POST /api/owner/backups/cloud-upload` to trigger an upload, `POST /api/owner/backups/cloud-verify-restore` to download, decrypt, and verify 33-table restore parity in an isolated `:memory:` SQLite database, or upload an `.ojenc.json` file via `POST /api/owner/backups/restore-encrypted`.

### Layer 3 — Offline Portable Recovery Pack (`ONE_JUNUBI_OFFLINE_PACK_V1`)
- Downloadable from **Owner Studio → Backups & Integrity → Download Offline Recovery Pack** (`GET /api/owner/backups/export-offline-pack`).
- Bundles:
  - Full canonical `BackupArchive` (`sha256` verified)
  - `uploadedAssetManifest` listing files under `data/uploads/`
  - Step-by-step recovery instructions
  - Confirmation of excluded transient/secret tables
- Designed for secure offline USB or cold-storage archival paired with `data/uploads/`.

### Layer 4 — GitHub Repository Hygiene
- `.gitignore` strictly excludes:
  - `.env*` (preserving only `.env.example`)
  - `data/*.db*`, `data/backups/`, `data/uploads/`
  - `.pre_audit_backup/`, `.playwright-cli/`, `dev-dist/`
- Raw credentials, SQLite runtime files, private encryption keys, and local media binaries are never committed to GitHub source history.

---

## 2. Sensitive Data Exclusion Policy

To prevent credential leakage across backup media, the following volatile or secret tables are **intentionally excluded** from `BACKUP_TABLES`:
- `otp_challenges` — Single-use salted SHA-256 6-digit OTP challenges
- `user_sessions` — Active device session records
- `rate_limits` — Transient login/recovery attempt counters
- `provider_secrets` — Encrypted API credentials (managed independently via environment secrets or Owner Studio)

---

## 3. Recovery Procedures & Integrity Drill

1. **Pre-flight Health Check:** Run `GET /api/owner/integrity` (`runDatabaseIntegrityCheck`) to verify SQLite `PRAGMA integrity_check`, zero orphaned comments/posts, and SHA-256 match on the latest snapshot.
2. **Non-destructive Round-Trip Verification:** Run `POST /api/owner/backups/verify-restore` (`verifyBackupRestoreRoundTrip`) to export all 33 backed-up tables, restore them into an isolated `:memory:` SQLite database, and confirm row-for-row parity without touching live data.
3. **Remote Cloud Restore Drill:** Once S3-compatible credentials are configured, run `POST /api/owner/backups/cloud-verify-restore` to download the latest remote `.ojenc` object, decrypt it, and verify full 33-table parity in memory.
4. **Full Restore:**
   - **Plain / Offline Pack:** Upload or paste the `archive` JSON object into **Owner Studio → Backups & Integrity** (`POST /api/owner/backups/restore`).
   - **Encrypted Cloud Envelope:** Provide the `.ojenc.json` payload and passphrase to `POST /api/owner/backups/restore-encrypted`.
   - Always verify after restore that `PRAGMA integrity_check` returns `ok`.
5. **Failure Alerts:** Check `backup_alerts` (surfaced inside Owner Studio → Backups & Integrity) whenever a local snapshot, cloud upload, or integrity verification fails. Do not delete older snapshots until alerts are resolved.
