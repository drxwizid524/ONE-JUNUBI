# ONE JUNUBI — Official App Store Release Kit

This folder contains the **real packaging configurations, app identifiers, permissions declarations, bilingual descriptions, and Smart TV manifests** prepared for official store submissions.

> **Important Honesty Note:** Files inside `/store-release/` are **ready-to-build packaging templates** — they are **not** compiled/signed store binaries (`.aab`, `.ipa`, `.msix`, `.wgt`, `.ipk`) and **not** submitted or approved store listings yet. Official store submission cannot be performed from this workspace without the company owner's verified developer accounts, identity verification, legal approvals, and signing keys.

## What Is Ready Here
- **Package ID:** `com.onejunubi.world` · Version `1.0.0` (Build `1`)
- **Verified App Icons:** `/public/pwa-192x192.png` (`192×192`), `/public/pwa-512x512.png` (`512×512`), `/public/pwa-maskable-512x512.png` (`512×512`), `/public/apple-touch-icon.png` (`180×180`)
- **Public Bilingual Legal Pages:** `/privacy.html` (`/privacy`) and `/terms.html` (`/terms`)
- **Store Metadata & Disclosures:** `store-metadata.json`
- **Android / Google Play:** `android/twa-manifest.json`, `android/assetlinks.template.json`, `capacitor.config.json`
- **iOS / Apple App Store:** `capacitor.config.json` *(requires macOS + Xcode + Apple Developer Program)*
- **Windows / Microsoft Store:** `microsoft-store/msix-manifest-notes.json`
- **Samsung Smart TV (Tizen):** `samsung-tizen/config.xml`
- **LG Smart TV (webOS):** `lg-webos/appinfo.json`

## Required Owner Accounts & Fees (Handled by Owner or Eligible Adult Representative)
| Store | Account Needed | Typical Vendor Fee | Verification Required |
| --- | --- | --- | --- |
| **Google Play Store** (Android & Android TV) | Google Play Console (Organization or Individual) | `$25` one-time | Government ID / organization verification & adult legal acceptance |
| **Apple App Store** (iPhone, iPad, Mac) | Apple Developer Program | `$99/year` | Identity verification & adult legal agreement |
| **Microsoft Store** (Windows 10/11) | Microsoft Partner Center | Free–`$19`–`$99` (varies by account type) | Identity / business verification |
| **Samsung Smart TV** | Samsung Seller Office | Free registration | Partner verification & Tizen TV review |
| **LG Smart TV** | LG Seller Lounge | Free registration | Partner verification & webOS TV review |

**Security rule:** Signing keystores (`.jks`, `.keystore`, `.p12`, `.mobileprovision`) are permanently blocked by `.gitignore` and must never be committed to GitHub.
