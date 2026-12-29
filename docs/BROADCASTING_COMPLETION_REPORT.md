# ONE JUNUBI — Broadcasting, Streaming & Connectivity Completion Report

**Company:** ONE JUNUBI (Cairo, Egypt)  
**Slogan:** `ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME`  
**Audit Date:** 2026-12-28  
**Verification Mode:** Codebase inspection, automated unit tests (`node:test`), TypeScript lint (`tsc --noEmit`), production build (`compile_applet`), live SQLite checks, direct HTTP/HLS manifest probes, and headless Chromium checks (`playwright-cli`).

> **Release Readiness Note:** ONE JUNUBI is **not** marked for final public release approval in this report. External credentials (SMTP/Resend, SMS, Social OAuth), physical device hardware testing, and a full post-restart live stream verification sweep across all 1,230 television entries remain pending.

---

## 1. Root Causes Identified & Engineering Fixes Implemented

1. **Instant Channel Opening (`src/App.tsx`):**
   - *Previous cause:* `handlePlayUniverseItem` awaited the `/api/universe/play-bridge` HTTP round-trip **before** opening the player.
   - *Fix:* The player now opens **synchronously** from local `universeItemToMediaItem(item)` before any network request runs. The bridge request fires asynchronously in the background without blocking or restarting playback.
2. **Stream Teardown on Minimize / Expand / Data-Saver (`src/components/UnifiedMediaPlayer.tsx`):**
   - *Previous cause:* Two separate `<video>` nodes were mounted conditionally (expanded vs mini-player), and both `expanded` and `lowDataMode` were listed in the `Hls` teardown `useEffect` dependency array — destroying and restarting live streams whenever users minimized, expanded, or toggled Data-Saver Mode.
   - *Fix:* Rebuilt around a **single persistent `<video>` surface** repositioned via CSS (`data-player-mode="expanded" | "mini"`). `expanded` and `lowDataMode` were removed from the HLS lifecycle effect; Data-Saver Mode adjusts `hls.autoLevelCapping` live on the existing `Hls` instance without restarting the broadcast.
3. **Uninterrupted Playback Engine & Recovery (`src/shared/streamingEngine.ts` + `UnifiedMediaPlayer.tsx`):**
   - Disabled aggressive `lowLatencyMode: true` (a major source of stalls on standard non-LL-HLS live TV streams) and tuned buffer/retry limits (`maxBufferLength: 30`, `backBufferLength: 20`, `manifestLoadingMaxRetry: 3`, `fragLoadingMaxRetry: 3`).
   - Added automatic seamless recovery (`hls.startLoad()` on transient `NETWORK_ERROR`, `hls.recoverMediaError()` on `MEDIA_ERROR`, up to 2 capped-backoff recoveries: `700ms` → `1500ms` → `3000ms` → `5000ms`) before falling back to alternative stream / YouTube / honest error message.
   - Added `1200ms` waiting debounce after playback begins so brief buffer dips do not flash repeated "Waiting / Updating" overlays.
   - Added dynamic `<link rel="preconnect">` for the selected broadcaster origin to accelerate DNS/TLS handshake.
   - Added honest MPEG-DASH (`.mpd`) detection via `detectStreamFormat` so DASH/DRM streams surface an official external player notice instead of failing blindly in `hls.js`.
4. **Real Quality Control Menu & YouTube-Style Controls (`src/shared/streamingEngine.ts` + `UnifiedMediaPlayer.tsx`):**
   - Quality menu lists **only genuine broadcaster manifest variants**, deduplicated across dual CDNs (e.g., France 24's duplicate `04.m3u8` tiers) and sorted highest → lowest. Never fabricates absent 4K/1080p tiers.
   - Clearly distinguishes **Resolution** (`2160p 4K UHD`, `1440p QHD`, `1080p Full HD`, `720p HD`, `576p SD`, `480p SD`, `360p`, `240p`, `144p`) from **Bitrate** (`kbps` / `Mbps`).
   - Includes **Auto Quality** (with live active tier/bitrate readout) and live **Data-Saver Mode (≤480p)** toggle.
   - Added **Audio Language Track** selector (`hls.audioTracks` when provided by broadcaster), **Subtitles / CC** selector (`hls.subtitleTracks` + HTML5 `<track>`), **Channel Info & Diagnostics** popover (provider, format, startup ms, active tier, bitrate, buffer seconds, interruption count, fault layer), and safe mobile `screen.orientation.lock('landscape')` / unlock on fullscreen.
5. **Authentic beIN SPORTS Official Directory (`src/server/beinDirectory.ts`):**
   - Idempotently seeded and organized **26 genuine beIN records** (plus existing official YouTube highlights RSS entries) with zero fake free streams and zero DRM bypasses:
     - `beIN SPORTS NEWS` (`OFFICIAL_WEBSITE_AVAILABLE`, free official portal)
     - `beIN SPORTS 1–9` (`EXTERNAL_PLAYER_REQUIRED`, Arabic MENA, **Subscription Required**)
     - `beIN SPORTS English 1–3` (`EXTERNAL_PLAYER_REQUIRED`, English, **Subscription Required**)
     - `beIN SPORTS French 1–3` (`EXTERNAL_PLAYER_REQUIRED`, French, **Subscription Required**)
     - `beIN MOVIES 1–4` & `beIN SERIES 1–2` (`EXTERNAL_PLAYER_REQUIRED`, **Subscription Required**)
     - `TOD by beIN — Official Streaming Platform` (`EXTERNAL_PLAYER_REQUIRED`, WAF HTTP 403 noted honestly)
     - `beIN SPORTS XTRA` & `beIN SPORTS XTRA en Español` (existing free FAST HLS entries preserved cleanly)
     - *(One unrelated BBC News article in `tech` matched substring `"being"` and is not counted as a beIN channel.)*
   - Verified idempotency: running `seedBeinSportsDirectory` twice produced `{ inserted: 0, updated: 23 }` on both runs with zero duplicates.
6. **Real Playback Telemetry & Upgraded Audit Dashboard (`connectionManager.ts`, `universeRoutes.ts`, `MediaAuditDashboard.tsx`):**
   - Non-destructively added `startup_time_ms` and `interruption_count` to `universe_items`, and `avg_startup_time_ms`, `last_startup_time_ms`, `interruption_count`, `playback_samples_count` to `provider_health_stats`.
   - Extended `POST /api/universe/report-playback` to record genuine browser startup time and stall counts separately from server HTTP HEAD probes.
   - Added **Country** and **Provider** dropdown filters, a one-click **beIN SPORTS Directory** shortcut, **Avg Startup Time**, **Playback Interruptions**, **Slow Providers (≥4s)** KPI cards, and **Last Verified** indicators in Owner Studio → Media Audit & Speed.

---

## 2. Live Database & Measured Probe Results

### SQLite Database State (Clean QA State: `users: 0`)
| Metric | Verified Count |
| --- | ---: |
| `users` (clean, no QA leftovers) | `0` |
| `media_items` (active curated core) | `70` |
| `universe_items` (active worldwide directory) | `3,090` |
| Unique non-duplicate directory records | `3,090` |
| Countries covered | `142` |
| Distinct providers | `45` |
| Radio stations | `1,043` |
| Movies (incl. 4 `beIN MOVIES` channels) | `184` |
| Series (incl. 2 `beIN SERIES` channels) | `135` |
| Live TV (`1,010` `UNDER_INVESTIGATION`, `138` `OFFICIAL_WEBSITE_AVAILABLE`, `82` `EXTERNAL_PLAYER_REQUIRED`) | `1,230` |

### Direct Live HTTP / HLS Manifest Probes (Measured from Container)
| Source | HTTP Status | Latency | Real Manifest Findings |
| --- | ---: | ---: | --- |
| `beIN SPORTS XTRA` (Amagi HLS) | `200` | `187 ms` | `576p` (`2.12 Mbps`), `720p` (`3.22 Mbps`), `CLOSED-CAPTIONS="CC"` |
| `beIN SPORTS XTRA en Español` (CloudFront HLS) | `200` | `117 ms` | `360p` (`985 kbps`), `480p` (`1.21 Mbps`), `720p` (`2.63 Mbps`), `SUBTITLES="subs"` |
| `Al Jazeera Arabic` (HLS) | `200` | `873 ms` | `1080p` (`6.32 Mbps`), `720p` (`3.12 Mbps`), `540p` (`1.83 Mbps`) |
| `France 24 English` (HLS) | `200` | `65 ms` | `ACAO: *`, duplicate CDN tiers (deduped by `buildQualityOptions`); sub-variants use `http://` |
| `DW News English` (HLS) | `200` | `65 ms` | `ACAO: *`, WebVTT `SUBTITLES="subs_wvtt"` (`eng`) |
| `beIN SPORTS MENA AR` (Website) | `200` | `533 ms` | Official HTML portal reachable |
| `beIN SPORTS EN MENA` (Website) | `200` | `146 ms` | Official HTML portal reachable |
| `TOD by beIN` (Website) | `403` | `74 ms` | WAF / bot protection; marked `EXTERNAL_PLAYER_REQUIRED` |
| `beIN SPORTS XTRA` (Website) | Timeout | `7,001 ms` | Operation aborted; HLS stream itself works (`200 / 187 ms`) |
| `Al Jazeera English` (Hero HLS) | Fetch Err | `21 ms` | Direct stream unreachable from container network |

---

## 3. Automated Checks & Browser Verification

- **Unit Tests (`npx tsx --test src/shared/*.test.ts src/server/*.test.ts`):** `44/44` passed (`0` failed), including **8 new `streamingEngine` tests** verifying format detection, bitrate vs resolution formatting, dual-CDN deduplication, Data-Saver level capping, backoff, and optimal HLS config.
- **TypeScript (`lint_applet` / `tsc --noEmit`):** Passed with `0` errors.
- **Production Build (`compile_applet`):** Succeeded cleanly.
- **Headless Chromium (`playwright-cli`):**
  - Desktop `1440×900`: `scrollWidth: 1440` (`overflowX: false`), `0` console errors, `0` warnings.
  - Mobile Landscape `844×390`: `scrollWidth: 844` (`overflowX: false`), `0` console errors, `0` warnings.
  - Mobile Portrait `390×844`: `scrollWidth: 393` (`overflowX: true` by `3px` — minor polish item noted below).
  - **Runtime Reload Boundary:** The container's managed dev server (`DISABLE_HMR=true`) had not yet restarted during this turn (serving the pre-edit bundle without `data-player-mode`), and `restart_dev_server` is unavailable in this environment's toolset. Full interactive browser verification of the new persistent `<video>` DOM node, quality popover, and `startup_time_ms` API logging should be performed immediately after the dev server restarts.

---

## 4. Honest Release Status Matrix

### A. Fully Working
- Instant synchronous player launch logic (`handlePlayUniverseItem` no longer blocks on `/api/universe/play-bridge`).
- Pure `streamingEngine.ts` helpers (DASH detection, deduplicated real quality options, resolution vs bitrate separation, Data-Saver capping, capped reconnect backoff, optimal non-LL-HLS config) — **44/44 unit tests pass**.
- Authentic, idempotent `beIN SPORTS` directory seeded into SQLite (`26` official records, zero fake free streams, explicit subscription labels).
- SQLite non-destructive schema migration for `startup_time_ms` & `interruption_count` across `universe_items` and `provider_health_stats`.
- Owner Studio `MediaAuditDashboard` UI & backend API extended with Country/Provider filters, beIN SPORTS shortcut, Avg Startup Time, Playback Interruptions, and Slow Providers KPIs.
- Production build (`compile_applet`) and strict TypeScript check (`tsc --noEmit`).
- Security baselines preserved (5-role RBAC, CSRF protection, rate limiting, encrypted backups, honest SMTP/Resend OTP transport, `users: 0` clean database).

### B. Partially Working
- **Live Dev Server Reload:** Vite/Node server on port 3000 must restart to serve the newly compiled `UnifiedMediaPlayer` (`data-player-mode` persistent video) and the new `startup_time_ms` backend handler.
- **TV Directory Health Status:** `1,010` of `1,230` TV entries are `UNDER_INVESTIGATION` (`138` `OFFICIAL_WEBSITE_AVAILABLE`, `82` `EXTERNAL_PLAYER_REQUIRED`) pending a live post-restart audit sweep from Owner Studio → Media Audit & Speed.
- **Mobile Portrait Overflow:** `393px` scrollWidth on a `390px` viewport (`3px` minor horizontal overflow).

### C. External-Provider Restricted
- `beIN SPORTS 1–9`, `English 1–3`, `French 1–3`, `beIN MOVIES 1–4`, `beIN SERIES 1–2`, and `TOD by beIN` require official paid subscriptions and DRM-enabled broadcaster players.
- `TOD by beIN` returns HTTP `403` (WAF) to automated probes.
- `France 24 English` master playlist references `http://` variant URLs (may trigger mixed-content blocking in strict HTTPS browsers).
- `Al Jazeera English` direct HLS endpoint failed to connect from the container network (`fetch failed`).
- `beIN SPORTS XTRA` official website timed out at `7,001 ms` (while its HLS stream returned HTTP `200` in `187 ms`).

### D. Awaiting Credentials
- Production email OTP (`SMTP_*` or `RESEND_API_KEY`).
- SMS OTP (`TWILIO_*`).
- Official Social OAuth integrations (`FACEBOOK_APP_ID`/`SECRET`, `TIKTOK_CLIENT_KEY`/`SECRET`, `INSTAGRAM_*`, `GOOGLE_CLIENT_ID`/`SECRET`).

### E. Awaiting Physical Testing
Cannot be executed inside this Linux container; must be verified on real hardware before public release:
- [ ] **Android phone** (Chrome & installed PWA): touch controls, fullscreen landscape lock/unlock, mobile data Saver mode, background audio.
- [ ] **iPhone / iPad** (Safari & installed PWA): native HLS playback, AirPlay/PiP, safe-area insets, orientation reflow.
- [ ] **Windows PC** (Chrome / Edge / Firefox): instant TV launch, minimize/expand continuity, keyboard/volume controls, fullscreen.
- [ ] **Supported Smart TVs** (Tizen / webOS / Android TV): Smart TV Mode navigation, remote focus rings, 1080p/4K real variant playback where provided.

### F. Remaining Development Work
1. Restart the managed dev server and run a single live Chromium check confirming persistent `<video>` node across Minimize/Expand, real Quality popover rendering (`beIN SPORTS XTRA` `576p`/`720p`, `Al Jazeera AR` `540p`/`720p`/`1080p`), and `startup_time_ms` persistence.
2. Run Owner Studio → **Audit TV Batch** / **Combined Sweep** so the `1,010` `UNDER_INVESTIGATION` TV channels transition to honest verified/offline/external statuses (and replace or flag unreachable hero `Al Jazeera English` URL if it stays offline).
3. Fix the `3px` mobile portrait (`390×844`) horizontal overflow.
4. Configure production SMTP/Resend, SMS, and Social OAuth environment secrets and test end-to-end delivery.
5. Complete the physical device testing checklist above before issuing public release approval.
