# ONE JUNUBI — Final Owner Setup & Real-World Release Verification Report

**Company:** ONE JUNUBI  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Headquarters:** Cairo, Egypt  
**Official Email:** `onejunubi.2020@gmail.com`  
**Official Phone / WhatsApp:** `+20 114 948 3721`  
**Prepared:** 2026-12-27  
**App URL (Development):** `https://ais-dev-nvwmhm3cytuukqtm3lms72-343378670635.europe-west2.run.app`  
**App URL (Shared):** `https://ais-pre-nvwmhm3cytuukqtm3lms72-343378670635.europe-west2.run.app`

---

## Executive Summary

All core software, security, backup, content curation, manual social publishing, direct media uploads, and real SMTP/Resend email OTP transport code are implemented and tested end-to-end. However, **ONE JUNUBI is NOT yet approved for unrestricted public launch** until the company adds production email credentials (SMTP or Resend), claims the primary Owner account (`drxwizidbmbmusic@gmail.com` / `OWNER_PASSCODE`), confirms the official Instagram profile link, and completes physical device testing on real hardware.

> **Honest OTP Notice:** In-app OTP preview mode is **NOT** production email delivery. Until `SMTP_*` or `RESEND_API_KEY` + `SMTP_FROM` are configured in server secrets, the platform explicitly marks Email OTP as **Preview Mode Only (Not Production Email Delivery)**, blocks `POST /api/auth/password-reset/request` with HTTP `503`, and never exposes preview codes when `NODE_ENV=production` or when a mail provider is configured.

---

## A. Fully Completed and Production-Tested (Software & Server Level)

1. **Real SMTP / Resend Email OTP Transport (`src/server/mailer.ts`, `server.ts`)**
   - Wired `nodemailer` SMTP transport (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) and Resend HTTPS API (`RESEND_API_KEY`, `SMTP_FROM`).
   - Enforced 6-digit OTP generation, salted SHA-256 hashing, 10-minute expiration, 5-attempt lockout, per-user rate limiting, and audit logging.
   - Added `GET /api/auth/delivery-status` (returns only booleans & mode names; zero secrets exposed).
   - Added `POST /api/auth/password-reset/request` and `POST /api/auth/password-reset/confirm` with generic responses (prevents email enumeration) and full session revocation on reset.
   - Strictly suppresses `previewCode` whenever `NODE_ENV === 'production'` or an email provider is configured; fails loudly with HTTP `502` if a configured mail server rejects delivery.
   - Unit-tested (`src/server/mailer.test.ts` — 6 tests covering unconfigured preview detection, SMTP completeness checks, Resend detection, HTML escaping against XSS, and honest failure reporting).

2. **Account Recovery, 5-Role Permissions, Sessions & Security Guards**
   - One-time SHA-256 account recovery code (`OJ-XXXX-XXXX-XXXX`) verified end-to-end with automatic code rotation on use.
   - First-run Owner claim flow verified (`POST /api/owner/claim` with `OWNER_PASSCODE` override support); database left clean (`0` test users) so the real Owner claims the deployment.
   - Unauthenticated requests to `/api/owner/state` return HTTP `401`; 5-role access control (`owner`, `admin`, `editor`, `moderator`, `user`) enforced server-side.
   - Same-origin & custom-header CSRF protection enforced on cookie-authenticated mutations.
   - Active device sessions (`GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id`, revoke-all-other) verified.
   - Public Contact Portal (`POST /api/contact`) delivers directly to Owner Studio Inbox (`GET /api/owner/contact-messages`).

3. **Manual Social Media Publishing & Official Account Management**
   - **YouTube (`@onejunubi`, `UCrDUGUB5CF-OZFj1kE2nbKw`):** Live RSS feed connected and synced (`8` official entries).
   - **Facebook (`https://www.facebook.com/share/1Fd9vTDs19/`), TikTok (`@onejunubi64`), Instagram (awaiting URL), and YouTube:** Full manual **Create, Edit, Image Upload, Draft/Publish toggle, Feature toggle, and Delete** workflow verified end-to-end (`POST 201` → `PATCH 200` → `DELETE 200`).
   - Reconciled Facebook env var naming (`FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET`) across `.env.example`, `src/server/oauth.ts`, `src/server/universeSeed.ts`, and SQLite.
   - Added `Instagram` to the public `CompanySocialHubView` platform filter.
   - No fake social accounts or fake synchronized posts exist.

4. **Owner Studio Self-Service Media & Poster Uploads**
   - Direct file upload buttons (`POST /api/uploads`, 8 MB limit, PNG/JPG/WebP/MP3/M4A/MP4 allowlist, strict path confinement) added inside:
     - **ONE JUNUBI Social** manual post form (image/poster upload).
     - **Ads & Announcements** form (banner image upload + live preview).
     - **Inbox, Anthem & Tickets** Official Anthem form (audio/MP4 master upload + poster artwork upload + quick-pick dropdown for all 6 supplied tracks).
   - Verified end-to-end upload (`201`) and serving (`200`) with full cleanup of temporary QA files.

5. **Final Original Content Verification (All 17/17 Supplied Assets Unmodified)**
   - **6 MP3 Audio Tracks** verified HTTP `206` byte-range (`audio/mpeg`):
     1. `ONE_JUNUBI_9204ddf5.mp3` — *ONE JUNUBI — Official Anthem*
     2. `One_Junubi__1__cdb3b9f3.mp3` — *One Junubi / Ana Junubi*
     3. `Afrobeat_Anthem_36e218a0.mp3` — *ONE JUNUBI Afrobeat Orchestra Anthem*
     4. `Afrobeat_Anthem__1__a383d404.mp3` — *ONE JUNUBI Afrobeat Anthem (Alternate Mix)*
     5. `Juba_Street_Dance_27ec0771.mp3` — *Juba Street Dance*
     6. `Juba_Street_Dance__1__9f055ff0.mp3` — *Juba Street Dance (Extended Mix)*
   - **11 PNG Visual Assets** verified HTTP `206` byte-range (`image/png`): Official Glossy Emblem, Official Anthem Poster, 4 Homepage Showcase Carousel Banners (`object-contain`, uncropped), Unified Creative World identity poster, and 4 database-backed Promo Banners (General, Announcement, Sale, New Year).
   - Worldwide catalog preserved intact: **`38` core `media_items`**, **`2,918` `universe_items` across `142` countries**.

6. **Backup & Encrypted Recovery Verification**
   - Live `AES-256-GCM` encrypted export succeeded (`HTTP 200`).
   - Decryption/restore with a wrong passphrase was strictly rejected (`HTTP 400`).
   - Full `verifyBackupRestoreRoundTrip` passed: **`3,334 / 3,334` records** exported and restored identically (`SHA-256: 41186756709896390836c84122285407f864ef6b1a1818d3b8a4aed9e7ddbf00`).

7. **Automated Build, Lint, Unit Tests & Headless Browser Checks**
   - `npx tsx --test src/shared/*.test.ts src/server/*.test.ts`: **36/36 passed**.
   - `compile_applet`: Build succeeded.
   - `lint_applet` (`tsc --noEmit`): 0 errors.
   - Headless Chromium (`playwright-cli`) checks on updated `AuthModal` (Email OTP reset honest warning), `Owner Studio -> ONE JUNUBI Social`, and `Owner Studio -> Settings & Social APIs` (Email/SMS Readiness card): **0 console errors, 0 warnings**.
   - Dependency audit (`bun audit`): `nodemailer` has 0 advisories (3 moderate advisories exist only inside build-time sub-dependencies `vite-plugin-pwa > workbox-build > glob/minimatch`).

---

## B. Completed but Awaiting Physical Device Testing

> **Container Limitation:** Physical Android phones, iPhones, Windows PCs, and Smart TVs cannot be tested inside this Linux server container. PWA manifest, icons (`apple-touch-icon.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png` — all HTTP `200`), service worker (`vite-plugin-pwa`), responsive desktop/mobile layouts (`1440×900` & `390×844`), Arabic RTL, Light/Dark themes, and Smart TV Mode UI are built and ready for real hardware verification.

### Physical Device Owner Testing Checklist
- **Android Phone (Chrome):** Open app → confirm *"Install App"* prompt installs standalone icon → test Live TV, Radio, Official Anthem MP3 background playback, Sign In, and Owner Studio.
- **iPhone (Safari):** Open app → *Share → Add to Home Screen* → confirm `apple-touch-icon.png` → test audio playback lock-screen behavior, safe-area layout, and RTL Arabic mode.
- **Windows PC (Chrome / Edge):** Test desktop PWA install, widescreen hero carousel framing, global search, Owner Studio file uploads, and encrypted backup download.
- **Supported Smart TV (TV Browser):** Open *Smart TV Mode* → verify D-pad/remote focus navigation, readable distance typography, and live stream playback on TV network speeds.
- **Real Mobile & Wi-Fi Networks:** Measure stream startup speed and Low-Data / Lite Mode fallback on cellular connections.

---

## C. Awaiting Company Credentials or Owner Action

1. **Claim Primary Owner Account**
   - Register your official Owner account (`drxwizidbmbmusic@gmail.com`) in the app, save the generated `OJ-XXXX-XXXX-XXXX` Recovery Code offline, then open **Owner Studio → Claim Owner Management Access**.
   - Set `OWNER_PASSCODE` and `BACKUP_ENCRYPTION_KEY` in **Settings → Secrets** before opening the platform to the public.
2. **Production Email OTP Provider (Required to Exit Preview Mode)**
   - Add **SMTP** credentials (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) **OR** **Resend** (`RESEND_API_KEY`, `SMTP_FROM`) in **Settings → Secrets**.
   - Once set, restart the server and test a live 6-digit OTP email delivery and password reset email to `drxwizidbmbmusic@gmail.com` / `onejunubi.2020@gmail.com`.
3. **Optional Official Social API Credentials (Auto-Sync & Social Login)**
   - **Google Sign-In:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
   - **Facebook Login & Pages API:** `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` (requires Meta App Review)
   - **TikTok Creator / Display API:** `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` (requires TikTok Developer approval)
   - **Instagram Creator API:** `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` (requires Meta App Review)
4. **Confirm Official Instagram Profile Link**
   - Paste the verified ONE JUNUBI Instagram URL in **Owner Studio → ONE JUNUBI Social → INSTAGRAM → Edit Handle / Link**.
5. **External Content Discovery API Keys (Optional, in Owner Studio or Secrets)**
   - `TMDB_API_KEY`, `YOUTUBE_API_KEY`, `FOOTBALL_DATA_API_KEY`, `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`, `NEWSAPI_KEY`, `EVENTBRITE_TOKEN`.

---

## D. Remaining Development Work

1. **Live SMS OTP Carrier Integration:** SMS verification is honestly marked **Not Configured**; sending real SMS codes requires connecting a paid carrier gateway (e.g., Twilio Verify or Messages API) once company account credentials and sender ID approval are obtained.
2. **Automated Social Feed Token Exchange & Scheduled Sync:** OAuth callback CSRF verification is complete, but exchanging authorization codes for long-lived Meta/TikTok/Instagram Page tokens and polling posts automatically should be completed and tested once approved developer app credentials are available.
3. **Online VIP Payment Checkout:** VIP plans are currently owner-verified preview plans (`Online Checkout Disabled`); live billing requires selecting and integrating a supported payment processor.
4. **External Geo-Restricted Broadcasters:** Certain third-party HLS streams (e.g., Red Bull TV's Akamai playlist) geo-block server/region traffic (`EXTERNAL_PLAYER_REQUIRED`). These honestly link users to the broadcaster's live official portal rather than showing broken players.
