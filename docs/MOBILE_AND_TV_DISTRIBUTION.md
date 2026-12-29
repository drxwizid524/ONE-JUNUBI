# ONE JUNUBI — Mobile, Desktop & Smart TV Distribution Architecture

**Platform:** ONE JUNUBI Worldwide Media Platform  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Official Contact:** `onejunubi.2020@gmail.com` | `+20 114 948 3721`

---

## 1. Progressive Web App (PWA) & Installability
- Configured via `vite-plugin-pwa` with Web App Manifest (`/manifest.webmanifest`), offline asset caching, and custom install experience inside `InstallCenterModal.tsx`.
- Supports offline directory browsing via cached `localStorage` bootstrap snapshots and automatic offline action queue synchronization (`POST /api/sync`) once network connectivity returns.
- Includes **Low-Data / Lite Mode** (`oj_low_data`) honoring `navigator.connection.saveData` to reduce thumbnail bandwidth on constrained mobile networks.

## 2. Android Packaging (TWA / Capacitor)
- **Trusted Web Activity (TWA):** Package the deployed HTTPS origin via Bubblewrap CLI targeting Android API 34+, referencing `assetlinks.json` at `/.well-known/assetlinks.json` for seamless full-screen verification.
- **Capacitor Hybrid Option:** Point `webDir` to `dist/` (`npm run build`) with `server.url` configured for production HTTPS API routing and native background audio focus permissions for Live Radio (`Access Radio`, `Radio Miraya`, global stations).
- **Required Permissions:** `INTERNET`, `WAKE_LOCK` / foreground media service for uninterrupted radio audio playback.

## 3. iOS App Store Packaging (WKWebView / Capacitor)
- Bundle `dist/` in a signed iOS shell with `AVAudioSession` background audio entitlement enabled so radio streams continue cleanly with the screen locked.
- Ensure `playsinline` is retained on `<video>` tags (already present in `UnifiedMediaPlayer.tsx`) so inline and fullscreen transitions behave predictably on iOS Safari and WKWebView.
- Keep all external YouTube/broadcaster links compliant by using the verified external fallback button (`openOfficial`) when broadcasters disallow embedded playback.

## 4. Smart TV & 10-Foot Experience (`SmartTVMode.tsx`)
- Accessible from the sidebar, workspace footer, and **Install Center**.
- Built for Android TV, Samsung Tizen, and LG webOS browsers:
  - Large high-contrast channel tiles (`focus-visible` outlines for D-pad remote arrow navigation)
  - Direct launch into `UnifiedMediaPlayer` fullscreen playback (`contained` / `cover` / `zoom` fit toggles)
  - Dedicated Live TV, Worldwide Radio, Movies & Series, and Football feeds without clutter.
