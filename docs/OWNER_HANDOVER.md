# ONE JUNUBI WORLD — Simple Owner Handover Guide

**Prepared for:** ONE JUNUBI Company Owner (`drxwizidbmbmusic@gmail.com`)  
**Company Contact:** `onejunubi.2020@gmail.com` · `+20 114 948 3721` · Cairo, Egypt  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Last Updated:** December 29, 2026

> **Plain-English Release Status:** The **website & installable web app (PWA)** are completely built, checked, backed up, and ready for you to click **Publish**. It is **not** marked "fully released" yet because publishing, connecting GitHub, adding private passwords/keys, connecting separate Live Radio/TV projects, store developer accounts/fees/approvals, and testing on real physical devices require **your** authorization and accounts.

---

## 1. Website & App Links Status

| Platform | Product Type | Current Status | Link / What Exists Today |
| --- | --- | --- | --- |
| **Public Website** | Web App + Installable PWA *(not a native store app)* | **Ready to Publish** | Development preview: `https://ais-dev-nvwmhm3cytuukqtm3lms72-343378670635.europe-west2.run.app` · Pre-release link: `https://ais-pre-nvwmhm3cytuukqtm3lms72-343378670635.europe-west2.run.app` · Click **Publish** to activate the public live link. |
| **Privacy Policy & Terms** | Required Store Legal Pages (English & Arabic) | **Completed & Built** | `/privacy.html` (also `/privacy`) and `/terms.html` (also `/terms`) — linked in the footer and Install Center. |
| **Google Play Store** (Android & Android TV) | Native Wrapper App (`.aab`) | **Prepared — Awaiting Account & Submission** | Listing copy, icons, package name (`com.onejunubi.world`), permissions & TWA config are prepared in `store-release/`. No Play Store listing exists yet. |
| **Apple App Store** (iPhone & iPad) | Native App (`.ipa`) | **Prepared — Awaiting Account & Submission** | Package config, icons, Privacy/Terms & background-audio notes are prepared. Requires Apple Developer Program + macOS/Xcode submission. |
| **Microsoft Store** (Windows 10/11) | Packaged Windows App (`.msix`) | **Prepared — Awaiting Account & Submission** | MSIX metadata prepared. Requires Microsoft Partner Center account & publishing URL. |
| **macOS** | Browser PWA (now) / Optional Signed Mac App | **PWA Ready — Native App Awaiting Apple Account** | Users can install in Chrome/Safari once published; native signed app requires Apple Developer Program. |
| **Samsung Smart TV (Tizen)** | TV Package (`.wgt`) | **Prepared — Awaiting Seller Account & TV Test** | Tizen `config.xml` prepared; Smart TV remote mode is built into the website. |
| **LG Smart TV (webOS)** | TV Package (`.ipk`) | **Prepared — Awaiting Seller Account & TV Test** | webOS `appinfo.json` prepared; Smart TV remote mode is built into the website. |

---

## 2. How to Log In as Owner

1. Open the ONE JUNUBI website and click **Sign In**.
2. Sign in with your registered owner account (`drxwizidbmbmusic@gmail.com`). *(Your account is safely preserved in the database — we did not reset or delete it.)*
3. Click **Owner Studio** in the menu or bottom footer.
4. For strongest production security, add a private `OWNER_PASSCODE` and `SESSION_SECRET` inside the platform's **Secrets / Environment Settings** (never share them in chat or email).

---

## 3. Simple Day-to-Day Platform Management (No Coding Needed)

Inside **Owner Studio**, you can directly manage the live platform:
- **TV, Radio & Media:** Add or edit channels, paste an official logo/poster URL, upload an image from your device, remove artwork, update English/Arabic titles & descriptions, and mark items Featured or Active.
- **World Content Engine:** View live provider sync status (note: `gdelt-doc` news feed currently returns a rate-limit error `HTTP 429` from the external site).
- **Ads & Announcements:** Edit or publish the welcome banners and promotional cards.
- **Users, Roles & VIP / Moderation:** Manage accounts, hide/remove reported posts or comments, and reply to community messages inside **Inbox**.
- **Settings & Company Info:** Update slogan, contact email, phone, WhatsApp, and featured hero item.

---

## 4. Backups & Recovery (Plain English)

- Your live database currently has **`3,395` verified records** (plus your owner account and all **`18` original uploaded logo/audio/banner files**).
- A fresh backup (`one-junubi-backup-2026-12-29T09-57-32-136Z.json`) is saved on the server right now.
- **To save a copy anytime:** Go to **Owner Studio → Backups & Integrity** and click **Create Backup** or **Export Encrypted Backup**.
- **Off-site Cloud Protection:** The encrypted S3-compatible backup system is already built. Once you enter cloud storage keys (e.g., Cloudflare R2, Backblaze B2, or AWS S3) in server settings, backups can automatically upload off-site so your data survives even a server crash.

---

## 5. How Future Updates Keep Working Safely

Releasing does **not** close this project:
- **Development (this workspace):** Where new features and fixes are built safely without interrupting visitors.
- **Staging / Pre-Release (`ais-pre-...` link):** Where updates are reviewed before going live.
- **Production (published link):** What public users see.
- Every future update preserves your existing users, media, settings, and original assets, and automatically saves a backup snapshot before major changes.

---

## 6. Exact Things Only YOU (or an Eligible Adult Representative) Need to Do

You do **not** need to run GitHub commands, terminals, or write code. Just handle these clicks, accounts, and approvals:

1. **Click "Publish"** (button shown in chat) to make the latest website live over HTTPS and activate the newest backend features (`Continue Watching` server sync, `/api/v1/version`, shared Radio/TV APIs, and `/privacy` + `/terms` routes).
2. **Click "Sync to GitHub"** (button shown in chat) to connect the company-owned GitHub repository and turn on automatic safety checks. *(Signing keys, passwords, and `.env` files are automatically blocked from being uploaded.)*
3. **Share Access (Optional) to Separate Projects:** If you want the separate *ONE JUNUBI Live Radio* and *ONE JUNUBI Live TV* apps connected to this hub, share their repository links/access when ready.
4. **Add Private Server Passwords & API Keys** (when ready, inside secure server settings):
   - Security: `OWNER_PASSCODE`, `SESSION_SECRET`, `SECRETS_ENCRYPTION_KEY`, `BACKUP_ENCRYPTION_KEY`
   - Cloud Backup: `CLOUD_BACKUP_ENDPOINT`, `CLOUD_BACKUP_BUCKET`, `CLOUD_BACKUP_REGION`, `CLOUD_BACKUP_ACCESS_KEY_ID`, `CLOUD_BACKUP_SECRET_ACCESS_KEY`
   - Optional Integrations: Email (`SMTP_*` or `RESEND_API_KEY`), SMS (`TWILIO_*`), Google/Facebook login, TMDB, YouTube, Football-Data, Spotify, NewsAPI, Eventbrite
5. **Open Official Store Developer Accounts** (must be completed by the company owner or an eligible adult authorized representative with real ID/payment):
   - **Google Play Console** (`$25` one-time) — for Android & Android TV
   - **Apple Developer Program** (`$99/year`) — for iPhone, iPad & signed Mac app
   - **Microsoft Partner Center** — for Windows 10/11 Store
   - **Samsung Seller Office** & **LG Seller Lounge** — for Smart TV stores
6. **Broadcast Licensing:** Confirm official rights/agreements before directly streaming any paid channels (currently Shahid, beIN, TOD, Netflix, and Disney+ safely open their official subscription portals).
7. **Real Device Check:** Open the published link on your own Android phone, iPhone/iPad, Windows PC, Mac, and Smart TV to confirm playback and remote navigation before announcing a full worldwide launch.
