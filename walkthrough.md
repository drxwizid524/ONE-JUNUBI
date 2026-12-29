# Security Summary

**Reviewed Files**: 14 (`server.ts`, `src/server/auth.ts`, `src/server/security.ts`, `src/server/backups.ts`, `src/server/db.ts`, `src/server/universeRoutes.ts`, `src/server/discoveryEngine.ts`, `src/server/universeSeed.ts`, `src/shared/types.ts`, `src/shared/universeUtils.ts`, `src/components/UnifiedMediaPlayer.tsx`, `src/components/ProfileSettingsModal.tsx`, `src/components/OwnerDashboardView.tsx`, `.gitignore`)
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unlimited Auth & Recovery Attempts | `server.ts` | 583 | Login and recovery routes did not throttle repeated guessing bursts across restarts. | High | Fixed | Added SQLite-backed sliding-window rate limits and temporary lockouts via `checkAndConsumeRateLimit` on login, registration, and recovery routes. |
| Session Revocation Gap | `src/server/auth.ts` | 68 | Signed tokens lacked individual session IDs and server-side revocation tracking for active devices. | High | Fixed | Added per-login `sid` session IDs backed by `user_sessions` with remote device listing, single-device logout, and revoke-all support. |
| Privilege Granularity | `src/server/security.ts` | 5 | Staff actions lacked distinct editorial, moderation, administrative, and owner permission tiers. | Medium | Fixed | Enforced 5-role authorization (`owner`, `admin`, `editor`, `moderator`, `user`) across Owner Studio and Universe editorial routes with audit logging. |
| Unverified Email / OTP Protection | `server.ts` | 741 | Accounts lacked temporary 6-digit verification challenges stored with one-way hashes. | Medium | Fixed | Added single-use salted SHA-256 OTP challenges (`otp_challenges`) with 10-minute expiration and 5-attempt caps. |
| Sensitive Tables in Plaintext Backups | `src/server/backups.ts` | 11 | Transient OTP codes, active session rows, rate limits, and secrets required strict exclusion plus cloud encryption. | High | Fixed | Excluded `otp_challenges`, `user_sessions`, `rate_limits`, and `provider_secrets` from `BACKUP_TABLES` and added AES-256-GCM encrypted backup exports (`ONE_JUNUBI_ENC_V1`). |
| Direct Media Download Policy | `src/server/security.ts` | 158 | Media download requests needed strict source verification to block live streams and third-party video platforms. | Medium | Fixed | Added `evaluateAuthorizedDownload` allowing downloads solely for ONE JUNUBI `/uploads/` assets and marked open-license archives. |
| Repository Exclusion Hygiene | `.gitignore` | 7 | Runtime SQLite database files, backup snapshots, and uploaded media needed explicit Git exclusion. | Medium | Fixed | Updated `.gitignore` to ignore `data/*.db*`, `data/backups/`, `data/uploads/`, `.pre_audit_backup/`, and `.playwright-cli/`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Password & Recovery Hashing | `src/server/auth.ts` | Passwords use `scryptSync` with per-user 16-byte random salts and `timingSafeEqual`; recovery and OTP codes are SHA-256 hashed. |
| Cross-Origin Mutation Guard | `src/server/auth.ts` | Cookie-authenticated mutations validate `Origin` / `Referer` hosts against allowed hosts or require an explicit same-origin header. |
| Database Parameterization | `server.ts` | All SQLite queries bind user-supplied parameters using prepared statements rather than string concatenation. |
| Encrypted Provider Secrets | `src/server/secrets.ts` | External provider API keys are encrypted at rest with AES-256-GCM and masked in all dashboard API responses. |
| Transitive Dev Tooling Note | `package.json` | Dependency scan (`bun audit`) reported 3 moderate build-time advisories inside `vite-plugin-pwa > workbox-build > glob@11.1.0 / minimatch` (not bundled into runtime output). |

---

## PoC Verification

### 1. Brute-Force Login & Recovery Throttling

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication Rate Limiting |
| Impact | High |
| Affected File | `server.ts:589` |
| Test Scenario | Sending repeated invalid password attempts for the same IP and email within a 5-minute window to `POST /api/auth/login`. |

#### How It Was Fixed
Each failed attempt increments a persistent SQLite counter keyed by client IP and identifier (`checkAndConsumeRateLimit`) and enforces a temporary lockout after exceeding allowed attempts.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Repeated login requests arrive at `POST /api/auth/login` (`server.ts:583`). | Request enters handler |
| 2 | Handler calls `checkAndConsumeRateLimit(db, key, 6, 300, 600)` (`server.ts:589`). | Counter increments in `rate_limits` |
| 3 | On attempt 7 within 300s, `allowed` is `false`, `retryAfterSeconds` is returned with HTTP `429` (`server.ts:591`). | **Handled Safely** |

#### Conclusion
**Fix Verified** — Repeated credential guessing bursts are throttled and temporarily locked out across requests and server restarts.

---

### 2. Revoked Session Rejection & OTP Single-Use Enforcement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Session Persistence After Revocation / OTP Replay |
| Impact | High |
| Affected File | `server.ts:212`, `server.ts:791` |
| Test Scenario | Reusing an HMAC-valid cookie/Bearer token after `DELETE /api/auth/sessions/:id`, or submitting an already-consumed 6-digit OTP code to `POST /api/auth/otp/verify`. |

#### How It Was Fixed
Request authentication checks `user_sessions` for an unrevoked, unexpired `sid` record, and OTP verification validates the salted SHA-256 hash and stamps `consumed_at` immediately upon success.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request presents previously valid token with `sid` to any authenticated route. | `authenticateRequest` extracts claims (`server.ts:206`) |
| 2 | Query checks `user_sessions WHERE id = ? AND revoked_at IS NULL` (`server.ts:212`). | Revoked session rejected |
| 3 | Submitting a consumed OTP at `POST /api/auth/otp/verify` checks `consumed_at IS NULL` (`server.ts:799`) and returns `404`. | **Handled Safely** |

#### Conclusion
**Fix Verified** — Signed tokens from logged-out devices are rejected immediately and single-use OTP codes cannot be replayed.

---

### 3. Third-Party Platform Download Blocking

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unauthorized External Media Download Request |
| Impact | Medium |
| Affected File | `src/server/security.ts:158` |
| Test Scenario | Requesting `GET /api/media/:id/download` or `GET /api/universe/:id/download` targeting a YouTube URL, TikTok URL, or live HLS/radio stream. |

#### How It Was Fixed
Download endpoints pass item metadata through `evaluateAuthorizedDownload`, which restricts downloads solely to local `/uploads/` assets or explicitly licensed archive files.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Download request arrives at `GET /api/media/:id/download` (`server.ts:989`). | Metadata loaded from DB |
| 2 | Handler calls `evaluateAuthorizedDownload(...)` (`src/server/security.ts:168`). | Matches YouTube/TikTok/live rule |
| 3 | Function returns `{ allowed: false }`, and endpoint responds with HTTP `403` (`server.ts:1005`). | **Handled Safely** |

#### Conclusion
**Fix Verified** — Third-party platform streams and live broadcasts are strictly blocked from direct file download endpoints.
