# ONE JUNUBI — Physical Device QA & Casting Test Checklist

**Company:** ONE JUNUBI · Cairo, Egypt  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Support:** `onejunubi.2020@gmail.com` · `+20 114 948 3721`  
**Status:** **PENDING PHYSICAL HARDWARE TESTING** *(do not mark any row PASS until tested on real physical hardware)*

Use this checklist on real devices before approving ONE JUNUBI for public release. Headless browser checks do **not** satisfy physical hardware QA.

---

## 1. Test Devices Matrix

| Platform | Target Model / OS / Browser | Install / PWA | Login & Owner Studio | Video / Radio Playback | Fullscreen / Remote | Reconnect / Low-Data | Result | Tester & Date |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| **Android Phone** | Android 12+ · Chrome | [ ] | [ ] | [ ] | [ ] | [ ] | PENDING | |
| **iPhone (iOS)** | iOS 16+ · Safari | [ ] | [ ] | [ ] | [ ] | [ ] | PENDING | |
| **Windows PC** | Windows 10/11 · Edge & Chrome | [ ] | [ ] | [ ] | [ ] | [ ] | PENDING | |
| **Smart TV — Android / Google TV** | Real TV or Box | [ ] | [ ] | [ ] | [ ] | [ ] | PENDING | |
| **Smart TV — Samsung Tizen** | Samsung TV Browser | [ ] | [ ] | [ ] | [ ] | [ ] | PENDING | |
| **Smart TV — LG webOS** | LG TV Browser | [ ] | [ ] | [ ] | [ ] | [ ] | PENDING | |
| **Amazon Fire TV** | Silk / TV Browser | [ ] | [ ] | [ ] | [ ] | [ ] | PENDING | |
| **Chromecast / Google Cast** | Real receiver on same Wi-Fi | [ ] | N/A | [ ] | [ ] | [ ] | PENDING | |
| **Apple AirPlay** | Apple TV / AirPlay 2 TV | [ ] | N/A | [ ] | [ ] | [ ] | PENDING | |

---

## 2. Detailed Verification Steps per Device

### A. Installation, Layout & Language
- [ ] App opens cleanly over HTTPS with zero certificate or blank-screen errors.
- [ ] **Install App** opens Install Center and PWA installs to home screen / desktop where supported.
- [ ] English (LTR) and Arabic (RTL) toggle switches layout cleanly without clipping or overlapping text.
- [ ] Dark and Light themes both maintain readable contrast.
- [ ] Mobile viewport shows no horizontal scrolling or cut-off player controls.

### B. Authentication, Recovery & Owner Studio
- [ ] Register first real owner account (`drxwizidbmbmusic@gmail.com`) **after** setting `OWNER_PASSCODE` and `SESSION_SECRET`.
- [ ] Verify email OTP arrives via real SMTP/Resend (not preview mode) and rejects expired/invalid codes.
- [ ] Confirm MFA / recovery code generation works and stores no plaintext secrets.
- [ ] Sign into Owner Studio and confirm all 14 tabs load cleanly, including **Backups** Layer A–D status.
- [ ] Confirm a standard viewer account receives access denied when opening Owner Studio or calling `/api/owner/*`.
- [ ] Test **Sign Out** and **Revoke All Sessions** across two separate devices.

### C. Live TV, Radio, Movies, Series & Sports Playback
- [ ] Start **Al Jazeera English** (Live TV) and record real time-to-first-frame on Wi-Fi and mobile data.
- [ ] Open **South Sudan Media Hub** and test **Eye Radio**, **Radio Miraya**, **SSBC Official** links/streams honestly.
- [ ] Test **Live TV** shows only broadcasters (no YouTube news clips tagged `LIVE`).
- [ ] Open **Movies & Series** and verify Apple TV/iTunes previews show **TRAILER PREVIEW / Play Trailer** while full open features show **PLAYABLE / Play**.
- [ ] Test **Football Centre**: verify fixtures, completed results, and 8 league standings tables load cleanly with no broken links.
- [ ] Test **Lite / Low-Data Mode** caps stream resolution at <=480p without interrupting playback.
- [ ] Temporarily toggle airplane mode / disconnect Wi-Fi and verify automatic reconnection + honest error messaging.

### D. Fullscreen, Smart TV D-Pad & Casting
- [ ] Enter and exit Fullscreen on video streams (and Picture-in-Picture where supported).
- [ ] Open **Smart TV Mode** and navigate strictly with TV remote D-Pad arrows, Enter/OK, Back/Escape, and media keys.
- [ ] On **Chrome/Edge/Android** with a real Chromecast on the same Wi-Fi, tap the player **Cast** button and verify video/audio plays on TV with working pause/volume.
- [ ] On **Safari (iOS/macOS)** with a real AirPlay TV on the same Wi-Fi, tap the player **Cast** button and confirm AirPlay picker routes media cleanly.
- [ ] Confirm non-castable YouTube/external portals display the honest guidance notice instead of pretending to cast.

---

## 3. Sign-Off
- **QA Lead Name:** ___________________________
- **Date Completed:** ___________________________
- **Release Recommendation:** `[ ] Approved` · `[ ] Approved with Minor Issues` · `[ ] Blocked`
- **Critical Issues Found:**
