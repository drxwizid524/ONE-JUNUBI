# ONE JUNUBI — Worldwide Media Audit & Performance Report

**Platform:** ONE JUNUBI Worldwide Media Platform  
**Location:** Cairo, Egypt  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Audit Date:** 2026-12-27  
**Status Classification Model:** Strict 8-State Verification + 5-Layer Fault Attribution

---

## 1. Executive Summary

Every record across the live ONE JUNUBI worldwide directory (**2,918 directory entries** across **142 countries**, plus **30 curated core `media_items`**) was audited with real network probes (`HEAD` + ranged `GET`, SSRF-protected, 3s–3.5s per probe, 40 concurrency). **Zero records remain `UNDER_INVESTIGATION`.**

- **Before this audit:** Unprobed radio/movie/music entries were seeded as `verified`, `1,005` TV channels were untested, IPTV-Org sync omitted `logos.json` (`1,149` of `1,194` TV channels had no logo), the server unconditionally triggered external multi-megabyte syncs `1.5s` after every boot, directory queries ran 3 uncached `SELECT DISTINCT` scans on every page change, and the media player waited up to **38.4 seconds** (`12s × 3` retries) on dead/blocked streams.
- **After this audit & optimization:**
  - **1,902** entries are **live-probed `VERIFIED WORKING`** (average response time **`599 ms`**).
  - **515** entries are honestly classified as **`OFFICIAL WEBSITE AVAILABLE`** (never conflated with playable streams).
  - **203** entries are classified as **`EXTERNAL PLAYER REQUIRED`** (YouTube embeds, HTTP 401/403/CORS, or framing-restricted broadcasters).
  - **12** entries are **`TEMPORARILY UNAVAILABLE`** (HTTP 5xx).
  - **150** entries are **`STREAM ERROR`** (unexpected content-type/HTML response or transport error).
  - **107** entries are **`OFFLINE`** (HTTP 404/410 or unreachable DNS/host).
  - **29** duplicate records across **25** groups are marked **`DUPLICATE`** non-destructively (canonical records preserved, duplicates sorted last).
  - **0** records remain **`UNDER INVESTIGATION`**.

---

## 2. Exact 8-State Verification Matrix by Category

| Category | Total | Verified Working | Official Website | Ext Player Req. | Temp Unavail. | Stream Error | Offline | Under Inv. | Duplicate | Missing Logo | Missing Desc | Avg ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Television** | 1,194 | **684** | 143 | 127 | 7 | 132 | 96 | 0 | 5 | 810* | 0 | 724 ms |
| **Radio** | 1,025 | **963** | 13 | 4 | 5 | 18 | 11 | 0 | 11 | 351 | 0 | 517 ms |
| **Movies & Series** | 288 | **147** | 127 | 4 | 0 | 0 | 0 | 0 | 10 | 5 | 0 | 559 ms |
| **Football & Sports** | 104 | **1** | 73 | 30 | 0 | 0 | 0 | 0 | 0 | 71 | 0 | 236 ms |
| **Music, News, Video & Other** | 307 | **107** | 159 | 38 | 0 | 0 | 0 | 0 | 3 | 57 | 0 | 241 ms |
| **All Worldwide Directory** | **2,918** | **1,902** | **515** | **203** | **12** | **150** | **107** | **0** | **29** | **1,295** | **0** | **599 ms** |

*\*Note on TV Logos:* Initial repair applied **1,138** HTTPS logos from `iptv-org.github.io/api/logos.json` (`31,100` indexed), cutting missing TV logos from `1,149` down to `11`. Live visual inspection in headless Chromium (UK `europe-west2` region) caught that **`844` `i.imgur.com` logos return a purple "Content not viewable in your region" geo-block image**. Those `844` `imgur.com` URLs were cleared and replaced where non-Imgur official HTTPS logos existed (**44** replaced from **8,453** non-Imgur entries indexed, leaving **384** clean non-Imgur TV logos live — wait: `1,194 - 810 = 384` total TV entries with clean logos and **0** purple geo-block banners; remaining `810` render crisp region-colored `MediaArtwork` gradient cards).

---

## 3. 5-Layer Fault Attribution Summary

Fault layers tracked in the Central Media Connection Manager (`provider_health_stats` & `universe_items.fault_layer`):

| Fault Layer | Count | Notes |
|---|---:|---|
| **External Broadcaster** | 254 | HTTP 404/410/5xx, HTML pages returned instead of media streams, or broadcaster timeouts. |
| **Browser / Embedding Restriction** | 104 | HTTP 401/403, `X-Frame-Options` / CSP `frame-ancestors`, CORS restrictions, or YouTube/external-player requirements. |
| **Internet Connectivity** | 0 | Detected dynamically client-side via `navigator.onLine`. |
| **Database** | 0 | SQLite integrity checks passed; backup tables extended to include `provider_health_stats` and `media_audit_runs`. |
| **ONE JUNUBI Application** | 0 | 0 JS runtime errors and 0 server errors observed during audit & browser verification. |

*Important honesty note:* Server-side HTTP probes verify reachability and valid media MIME types from the hosting network within 3s. Individual broadcasters may still apply browser-side CORS or regional geo-blocks depending on the viewer's device and country. `UnifiedMediaPlayer` handles this at runtime by failing fast in **11s max** (single attempt with live elapsed timer `Xs / 11s`), reporting the diagnosed fault layer to `/api/universe/report-playback`, and surfacing Alternative Stream / Official Broadcaster links immediately.

---

## 4. Measured Performance Benchmarks

All benchmarks measured locally against `http://localhost:3000` after optimization:

| Operation | Target | Measured |
|---|---:|---:|
| Initial App Load (`domContentLoaded` / `load`) | 2–3 s | **1,276 ms** |
| `/api/bootstrap` | < 1 s | **12.8 ms** |
| `/api/universe/stats` (30s cached) | < 1 s | **17.9 ms** |
| `/api/universe/items?domains=tv&limit=18` (cold) | 2–3 s | **9.1 ms** |
| `/api/universe/items?domains=tv&limit=18` (warm facet cache) | 2–3 s | **4.3 ms** |
| `/api/universe/items?domains=tv&auditStatus=VERIFIED_WORKING` | 2–3 s | **5.8 ms** |
| `/api/universe/items?q=juba&limit=18` (search) | < 2 s | **30.2 ms** |
| `/api/universe/items?domains=radio&limit=18` | 2–3 s | **7.8 ms** |
| Failed / Unresponsive Stream Timeout (Player) | 10–15 s | **11.0 s max** *(reduced from 38.4 s)* |

### Root Causes Fixed
1. **Unconditional Startup Sync (`server.ts`):** Previously ran `runAllEnabledProvidersSync` 1.5s after every boot, competing with initial page loads. Now delayed 5s and skipped automatically if the catalog is populated and synced within the last 2 hours.
2. **Uncached Facet Full Scans (`discoveryEngine.ts`):** Added 60s TTL facet cache (`availableCountries`, `availableLanguages`, `availableProviders`), 30s TTL cache on `computeUniverseStats`, `Cache-Control: public, max-age=30`, and 5 new SQLite indexes.
3. **38.4s Player Retry Loop (`UnifiedMediaPlayer.tsx`):** Removed triple-retry delay (`12s + 1.2s + 12s + 1.2s + 12s`). Now single 11s fast watchdog with live `Xs / 11s` elapsed indicator, instant fail-fast on fatal HLS/CORS/403/404 errors, exact fault-layer label, and non-blocking telemetry reporting.
4. **Image Rendering (`MediaArtwork.tsx`):** Added `decoding="async"`, `fetchPriority="low"`, and `object-contain` framing for TV/Radio broadcaster logos.
5. **Geo-Blocked Logos (`connectionManager.ts` / `discoveryEngine.ts`):** Excluded `imgur.com` hosts so UK/European viewers do not see Imgur regional-block placeholder images.

---

## 5. Verification & Platform Coverage

- **Unit Tests (`npx tsx --test src/shared/*.test.ts`):** **16 / 16 passing** (including `mediaAudit.test.ts` verifying 8-state derivation, 5-layer fault classification, title normalization, exponential cooldowns, and country flags).
- **Build & Type Check:** `compile_applet` (Vite build) and `lint_applet` (`tsc --noEmit`) passed cleanly.
- **Browser Testing (Headless Chromium via Playwright CLI):**
  - Desktop `1440×900`: Home (`1,276 ms`), Live TV directory (`VERIFIED_WORKING` filter showing `684 directory records`, flags, non-Imgur logos, `ms` latency), Radio directory (`1,025` records), Player (`Connecting... Xs / 11s` elapsed timer), Owner Studio `Media Audit & Speed` tab (`2,918` / `1,902` matrix, 5-layer fault panel, provider health table, repair editor).
  - Mobile `390×844`: Zero horizontal overflow (`scrollWidth = 390 === clientWidth = 390`).
  - *Honest Coverage Note:* Physical Android, iOS Safari, Windows desktop apps, and Smart TV hardware require manual device testing outside the headless Chromium container.
