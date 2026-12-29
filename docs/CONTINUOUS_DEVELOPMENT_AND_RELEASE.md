# ONE JUNUBI WORLD — Continuous Development, Safe Release & Distribution Guide

**Company:** ONE JUNUBI · Cairo, Egypt  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Contact:** `onejunubi.2020@gmail.com` · `+20 114 948 3721`  
**Platform Version:** `1.0.0` (verified live via `GET /api/v1/version`)

Releasing ONE JUNUBI WORLD to production never closes development. This workspace remains the active source of truth so updates, new channels, fixes, and security patches can be built, tested, and released continuously without disrupting public users or losing existing database records, owner accounts, settings, or original uploaded assets.

---

## 1. Environments

| Environment | Purpose | URL / Runtime | Data & Secrets |
| --- | --- | --- | --- |
| **Development** | Active feature work, bug fixes, schema tests, visual QA | AI Studio preview (`ais-dev-*.europe-west2.run.app`, port `3000`, `NODE_ENV=development`) | Workspace SQLite DB (`data/one_junubi.db`); service worker intentionally unregistered in dev to prevent stale-cache white screens. |
| **Staging / Pre-Release** | Final release verification before public rollout | Shared preview (`ais-pre-*.europe-west2.run.app`) or dedicated GitHub branch deploy (`staging`) | Same production build (`dist/`), tested with separate staging secrets & backups when available. |
| **Production** | Public users, broadcasters, and community accounts | Published AI Studio / Cloud Run HTTPS deployment (`NODE_ENV=production`) | Persistent storage + automated local & encrypted S3-compatible off-site backups (`CLOUD_BACKUP_*`, `BACKUP_ENCRYPTION_KEY`) + production `OWNER_PASSCODE` / `SESSION_SECRET` / `SECRETS_ENCRYPTION_KEY`. |

---

## 2. Standard 9-Step Future Update Workflow

Follow this exact cycle for every future feature, repair, or content-engine update:

1. **Pull / Sync Source:** Confirm the latest approved commit from the company-owned GitHub repository (`main` branch).
2. **Create Feature / Fix Branch:** Work on a short-lived branch (e.g., `feat/egypt-tv-guide` or `fix/player-audio-buffering`) while keeping Production untouched.
3. **Preserve Data & Assets:** Never delete user accounts (`users`), `media_items`, `universe_items`, `kv_settings`, or the `18` files in `/public/assets/aistudio/`.
4. **Apply Backwards-Compatible Migrations Only:** Use `CREATE TABLE IF NOT EXISTS`, nullable `ALTER TABLE ... ADD COLUMN` helpers, and record each migration idempotently in `schema_migrations` (`src/server/db.ts`).
5. **Run Automated Verification Gate:**
   - `npm run lint` (`tsc --noEmit`)
   - `npx --yes tsx --test src/**/*.test.ts`
   - `npx --yes tsx scripts/verify-backup-and-db.ts`
   - `npm run build`
6. **Verify in Development & Staging Preview:** Confirm Homepage, Live TV, Live Radio, Movies & Series, Search, Continue Watching, Accounts, and Owner Studio work on desktop (`1440×900`) and mobile (`390×844`) with zero console errors.
7. **Take Pre-Release Backup:** Create a snapshot in Owner Studio (and verify encrypted cloud upload once `CLOUD_BACKUP_*` credentials are active).
8. **Publish Zero-Downtime Release:** Merge to `main` and trigger **Publish** so the new compiled `dist/` bundle and Node server replace the previous revision cleanly.
9. **Post-Release Smoke Check:** Verify `GET /api/health`, `GET /api/v1/version`, `GET /api/v1/public/catalog/summary`, and Owner Studio login/release status (`GET /api/owner/release-status`).

---

## 3. Hotfix & Safe Rollback Strategy

- **Urgent Hotfix:** Branch from the current production tag (`v1.0.x`), apply the minimal fix, run the automated gate, snapshot DB, publish, and immediately merge back to `main`.
- **Application Rollback:** Redeploy the previous known-good Git commit / AI Studio release revision. Because migrations are strictly additive and backwards-compatible, older builds continue operating safely against the live SQLite schema.
- **Database Rollback (Disaster Recovery):** Only restore a backup snapshot when actual data corruption or accidental destructive edits occur:
  1. Verify integrity via `GET /api/owner/release-status` or `scripts/verify-backup-and-db.ts`.
  2. Restore from the latest encrypted off-site S3 archive (`POST /api/owner/backups/cloud-verify-restore` first to test non-destructively) or verified local archive in `data/backups/`.
  3. On startup, `src/server/db.ts` automatically runs `PRAGMA quick_check`, quarantines corrupt files without overwriting them, and attempts recovery from the latest verified backup.

---

## 4. Database Migrations & Version Tracking

- **Ledger Table:** `schema_migrations (id TEXT PRIMARY KEY, description TEXT NOT NULL, applied_at TEXT NOT NULL)`.
- **Current Baseline Migrations (`6`):**
  1. `001_core_schema` — Core users, media, social, settings, security, backup_logs, and audit_logs.
  2. `002_universe_directory` — Unified `universe_items`, `providers`, `sports_fixtures`, `sports_standings`, `artists`, and `country_directories`.
  3. `003_comments_parent_id` — Additive nullable `comments.parent_id` + index for nested replies.
  4. `004_view_history_duration_seconds` — Additive `view_history.duration_seconds` + index for Continue Watching.
  5. `005_media_artwork_persistence` — Artwork `thumbnail_url` on `media_items` and `image_url` on `announcements`.
  6. `006_schema_migrations_tracking` — Safe migration ledger for continuous releases.
- **Public Version Check:** `GET /api/v1/version` (non-sensitive JSON returning version, environment, migration count, latest migration ID, and timestamp).
- **Owner Release Console:** `GET /api/owner/release-status` (owner/admin only; reports DB integrity, migrations, backup count, boolean env readiness without leaking secret values, systems integration matrix, and distribution status).

---

## 5. GitHub, CI/CD & Backups

- **Workflows Already Ready in `/.github/workflows/`:**
  - `ci-and-verify.yml` — Automated type-check, test suite, build, and DB/backup verification on push/PR.
  - `scheduled-health-audit.yml` — Automated weekly integrity check and failure reporting.
- **Pending Owner Action:** Click **Sync to GitHub** to authorize and connect the company-owned repository. No `.git` remote is connected inside this workspace yet (`AWAITING OWNER AUTHORIZATION`).
- **4-Layer Backup Architecture:**
  1. Automated startup & periodic local snapshots (`data/backups/`).
  2. Owner-downloadable plaintext/SHA-256 verified JSON snapshot.
  3. AES-256-GCM encrypted backup export/restore (`BACKUP_ENCRYPTION_KEY`).
  4. S3-compatible off-site encrypted cloud backup engine (`src/server/cloudBackup.ts`) — **ready, awaiting `CLOUD_BACKUP_*` credentials** for live remote upload/restore proof.

---

## 6. Official Web, Desktop, Mobile & Smart TV Distribution Matrix

> **Honest Classification Rule:** An installable Progressive Web App (PWA) is **never** labeled a native Android, iOS, Windows, macOS, or Smart TV store application.

| Platform | Current Status | What Exists Today | Required for Official Store Release |
| --- | --- | --- | --- |
| **Web / Installable PWA** | `COMPLETED AND VERIFIED` | Responsive HTTPS web app, `manifest.webmanifest`, production `dist/sw.js` (`vite-plugin-pwa`), SEO/OpenGraph/JSON-LD. *(Public URL goes live once published.)* | Click **Publish** + verify HTTPS custom domain if desired. |
| **Android (Google Play)** | `AWAITING STORE APPROVAL` | PWA works in Chrome Android; wrapper guide documented in `docs/MOBILE_AND_TV_DISTRIBUTION.md`. | Google Play Console account (`$25`), Capacitor/TWA signed `.aab`, keystore management, privacy policy URL, store screenshots, and physical Android QA. |
| **iOS (Apple App Store)** | `AWAITING STORE APPROVAL` | PWA works in Safari iOS ("Add to Home Screen"). | Apple Developer Program (`$99/year`), macOS/Xcode build, Capacitor/native WKWebView wrapper, signing certificates, App Store review, and physical iPhone/iPad QA. |
| **Windows (MSIX / Store)** | `AWAITING STORE APPROVAL` | Installable via Edge/Chrome desktop PWA. | Microsoft Partner Center account, PWABuilder/Electron/Tauri signed `.msix` installer, EV/trusted code signing certificate, and Windows 10/11 QA. |
| **macOS (App Store / DMG)** | `AWAITING STORE APPROVAL` | Installable via Chrome/Safari desktop PWA. | Apple Developer Program, signed/notarized `.dmg` or Mac App Store bundle, and macOS QA. |
| **Android TV / Google TV** | `AWAITING STORE APPROVAL` | Remote-friendly responsive layout targets TV viewports. | Leanback TV manifest/icon, D-pad focus testing, Google Play TV review, and physical Android TV QA. |
| **Samsung Smart TV (Tizen)** | `AWAITING STORE APPROVAL` | Web-compatible player core (`hls.js` + standard HTML5). | Samsung Seller Office account, Tizen Studio `.wgt` package, Tizen device certificate, and physical Samsung TV QA. |
| **LG Smart TV (webOS)** | `AWAITING STORE APPROVAL` | Web-compatible player core. | LG Seller Lounge account, webOS `.ipk` package, LG SDK testing, and physical LG webOS TV QA. |

---

## 7. Security & Secrets Hygiene

- Never commit `.env`, API keys, passcodes, signing keystores, or encrypted backups to GitHub.
- Store all secrets strictly in server-side environment variables: `OWNER_PASSCODE`, `SESSION_SECRET`, `SECRETS_ENCRYPTION_KEY`, `BACKUP_ENCRYPTION_KEY`, `CLOUD_BACKUP_*`, SMTP/Resend, Twilio, OAuth, and media/sports API keys.
- Public endpoints (`/api/v1/version`, `/api/v1/public/*`, `/api/v1/control/health`) return non-sensitive directory/version metadata only.
- Owner endpoints (`/api/owner/*`, `/api/v1/control/status`) enforce session authentication and RBAC (`401` unauthenticated, `403` insufficient role).
