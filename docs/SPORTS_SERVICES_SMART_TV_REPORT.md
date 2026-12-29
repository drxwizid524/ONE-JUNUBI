# ONE JUNUBI — Sports, TV Services & Smart TV Integration Report

**Company:** ONE JUNUBI (Cairo, Egypt)  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Official Contact:** `onejunubi.2020@gmail.com` · `+20 114 948 3721`  
**Verification Date:** 2026-12-28

---

## 1. Live Database Snapshot (Verified via SQLite)

- **Users:** `0` (clean production state preserved)
- **Curated `media_items`:** `70`
- **Global Directory `universe_items`:** `3,094` (up from `3,090` after idempotent official services seed)
  - `tv`: `1,230`
  - `radio`: `1,043`
  - `movie`: `185`
  - `series`: `136`
  - `news`: `123`
  - `music`: `118`
  - `football`: `86`
  - `sports`: `58`
  - `tech`: `54`
  - `video`: `35`
  - `business`: `13`
  - `podcast`: `11`
  - `event`: `2`
- **beIN Media Group entries:** `27` (including `TOD by beIN — Official Streaming Platform` and free `beIN SPORTS XTRA` FAST HLS entries)
- **Official services seed idempotency:** Confirmed (`inserted: 0, updated: 4` across repeated executions).

---

## 2. Official Sports & Entertainment Services Classification

### Successfully Connected (Direct Playback or Official Portal/Directory)
- **beIN SPORTS XTRA (Free FAST HLS)** — Verified HLS stream (`576p`/`720p`, `29.97 fps`, CC).
- **beIN SPORTS XTRA en Español (Free FAST HLS)** — Verified HLS stream (`360p`/`480p`/`720p`, `29.97 fps`, Subtitles).
- **CAF Online** (`https://www.cafonline.com/`) — Official African football federation portal (AFCON, Champions League, standings, broadcast rights holders).
- **FIFA+** (`https://www.plus.fifa.com/`) — Official global free football portal (archive, documentaries, select live matches where regionally licensed).
- **UEFA.tv** (`https://www.uefa.tv/`) — Official European football portal (free registration, youth/women's matches, highlights & replays).
- **Olympics Channel** (`https://olympics.com/en/live/`) — Official IOC global free portal.
- **OnTime Sports** (`https://www.youtube.com/@OnTimeSports`) — Official Egyptian free broadcaster YouTube destination.

### Services Requiring Official External Apps (DRM / WAF Protected)
- **TOD by beIN** (`https://www.tod.tv/en`) — Geo-licensed in 21 MENA countries (including **Egypt, South Sudan, Sudan, Qatar, KSA, UAE**). WAF/DRM protected; opens cleanly in the official TOD app or browser portal.
- **Shahid VIP (MBC Shahid)** (`https://shahid.mbc.net/`) — Available worldwide (regional sports rights vary). Opens cleanly in official Shahid apps or web portal.
- **beIN SPORTS Live Encrypted Channels** (`https://www.beinsports.com/ar-mena/`) — Accessible via authorized `beIN CONNECT` / `TOD` apps only; zero DRM or subscription bypasses.

### Subscription-Required Services (Honest Labeling)
- **TOD by beIN** — Active official subscription required inside registered MENA country.
- **beIN SPORTS (Encrypted Channels 1–9, English 1–3, French 1–3, Movies, Series)** — Active official subscription required (free highlights & XTRA remain clearly labeled as free).
- **Shahid VIP (MBC Shahid)** — Free ad-supported tier available; VIP originals & live sports packages require an active official subscription.

### Not Connected / Unverified
- **Mini Sport** — Investigation found **no** recognized official live TV sports broadcaster named "Mini Sport." Search results consisted only of a children's sports-class booking app in Singapore/Taiwan (`minisport.sg`), casual mobile games, and unofficial third-party APK tools. Deliberately **NOT connected** to protect users from unofficial or pirated streams.

---

## 3. Sports Centre & Quality Honesty

- **Sports Centre (`SportsUniverseView.tsx`):** Integrated `OfficialServicesPanel` (wired directly to live coverage filtering) and Football competition scope filters (`All Football`, `Club Competitions`, `National Teams`, `International`) across football, basketball, cricket, tennis, motorsports, athletics, volleyball, and other sports.
- **Real Manifest-Only Quality Parsing (`streamingEngine.ts` & `UnifiedMediaPlayer.tsx`):**
  - Displays resolution (`SD`, `HD`, `Full HD`, `QHD`, `4K UHD`), bitrate (`kbps`/`Mbps`), **frame rate** (`29.97 fps`, `50 fps`, `60 fps`, etc.), and **dynamic range** (`HDR10`, `HLG HDR`, `SDR`) **strictly only when declared in the broadcaster's actual HLS manifest**.
  - Never advertises fabricated `4K`, `HDR`, or `120fps` labels.
  - Preserves exact fractional broadcast framerates (`29.97 fps`) via unit-tested tolerance (`< 0.01`).

---

## 4. Smart TV, Remote Control & 13-Platform Compatibility Matrix

Implemented in `SmartTVMode.tsx`, `UnifiedMediaPlayer.tsx`, and `InstallCenterModal.tsx`:

- **Web / PWA (Full Support):** Windows Computers & Laptops, Apple Mac Computers, Android Phones & Tablets, iPhone & iPad, Other Supported Evergreen Browsers (Linux / ChromeOS).
- **10-Foot Remote Mode (Browser + D-Pad Ready; Native Store Listings Require Vendor Packaging):** Samsung Smart TV (Tizen), LG Smart TV (webOS), Sony Smart TV (Google TV / Android TV), Hisense Smart TV (VIDAA / Google TV), TCL Smart TV (Google TV / Android TV / Roku note), Android TV, Google TV.
- **Cast SDK / Packaging Needed:** Google Chromecast (Chrome tab casting works today; native Cast SDK receiver integration pending).

### Remote Control & Keyboard Shortcuts
- **Smart TV Grid (`SmartTVMode.tsx`):** `Arrow Keys / D-Pad` navigate cards & services (`scrollIntoView`), `Enter` plays media or opens/filters the selected official service, `/` focuses live search, `Escape / Backspace` exits (guarded so typing in search or viewing the expanded player is never interrupted).
- **Expanded Player (`UnifiedMediaPlayer.tsx`):** `Space` (Play/Pause), `M` (Mute/Unmute), `F` (Fullscreen), `C` (Subtitles when available), `ArrowUp` / `ArrowDown` (Volume ±10%), `Escape` (Exit fullscreen → close popover → minimize player).
- **React Rules of Hooks Compliance:** Remote shortcut `useRef`/`useEffect` placed strictly above the early return.

---

## 5. Verification Status & Remaining Honest Limitations

### Verified in This Environment
- **Unit Tests (`npx tsx --test`):** All 48 unit tests across `src/shared/*.test.ts` and `src/server/*.test.ts` — **47/48 passed on full run**, caught fractional framerate rounding (`29.97 fps` → `30 fps`), fixed in `streamingEngine.ts`, and re-verified **9/9 pass** on `streamingEngine.test.ts`.
- **Production Build & TypeScript Lint:** `compile_applet` succeeded and `lint_applet` (`tsc --noEmit`) passed with 0 errors.
- **Headless Chromium (`playwright-cli`):** Verified desktop (`1440×900`, `0` overflow), mobile portrait (`390×844`), and mobile landscape (`844×390`, `0` overflow) with `0` console errors and `0` warnings.
- **Original Assets & DB Safety:** All 17 original user assets in `/public/assets/aistudio/` and existing records preserved; `users: 0`.

### Remaining Limitations (Honestly Documented)
1. **Managed Dev Server Restart Required:** `DISABLE_HMR=true` is active and `restart_dev_server` is unavailable in this toolset, so the live process on port `3000` still serves the pre-edit bundle (showing the `3px` mobile portrait overflow `393px` on `390px` viewport until restarted; `overflow-x-clip` is already compiled into the updated code).
2. **Physical Hardware Testing Pending:** Physical Samsung/LG/Sony/Hisense/TCL Smart TVs, Android TV, Google TV, Chromecast, Windows, Mac, Android, iPhone, and iPad hardware cannot be tested inside headless Linux Chromium.
3. **Native Store & Cast SDK Packaging Pending:** Google Cast receiver SDK, Samsung Tizen Seller Office, LG webOS Content Store, Apple App Store (`Capacitor`), Google Play TWA, and Roku BrightScript packages require vendor accounts and signing keys.
4. **External Production Credentials:** Real SMTP/Resend email OTP, SMS OTP, and live Social OAuth APIs remain unconfigured inside the container environment.
