# ONE JUNUBI — Control System API (`/api/v1/control/*`)

**Platform:** ONE JUNUBI Worldwide Media Platform  
**Version:** `v1`  
**Base URL:** `/api/v1/control`

---

## 1. Purpose
The Control System API provides structured operational telemetry, service readiness, provider status, and integrity health checks for external monitoring dashboards, CI verification scripts, and authorized management consoles.

## 2. Authentication & Security Boundaries
- **Public Liveness Endpoint:** `GET /api/v1/control/health` — Returns non-sensitive service liveness status and platform identity only.
- **Privileged Operational Endpoints:** Require a valid signed session with `owner` or `admin` role (`requireAdminOrOwner`) supplied via:
  - `Authorization: Bearer <token>` header (for automated tooling and mobile/TV management clients), **or**
  - First-party HttpOnly `oj_session` cookie paired with a same-origin `Origin` / `Referer` / `X-Requested-With: one-junubi-app` header on mutations.
- Cross-origin requests from untrusted origins are rejected (`403`).

---

## 3. Endpoints

### `GET /api/v1/control/health`
**Access:** Public  
**Response (`200 OK`):**
```json
{
  "ok": true,
  "service": "ONE JUNUBI Worldwide Media Platform",
  "version": "1.0.0",
  "timestamp": "2026-12-27T11:00:00.000Z"
}
```

### `GET /api/v1/control/status`
**Access:** `owner` or `admin` (`401`/`403` otherwise)  
**Response (`200 OK`):**
```json
{
  "ok": true,
  "platform": "ONE JUNUBI",
  "headquarters": "Cairo, Egypt",
  "integrity": {
    "ok": true,
    "sqliteIntegrity": "ok",
    "orphanedRecords": 0,
    "latestBackupValid": true
  },
  "directory": {
    "users": 4,
    "mediaItems": 42,
    "universeItems": 610,
    "providersActive": 14,
    "openContactMessages": 1,
    "unresolvedBackupAlerts": 0
  },
  "timestamp": "2026-12-27T11:00:00.000Z"
}
```

---

## 4. Related Owner Studio Control Routes
- `GET /api/owner/audit-logs` (`owner` / `admin`) — Inspect RBAC denials, OTP verification events, backup exports, password changes, and role updates.
- `GET /api/owner/contacts` & `PATCH /api/owner/contacts/:id` (`owner` / `admin`) — Triage incoming user support requests, bug reports, and artist submissions.
- `POST /api/owner/backups/export-encrypted` & `POST /api/owner/backups/restore-encrypted` (`owner`) — Programmatic AES-256-GCM encrypted backup and cross-device recovery.
- `GET /api/owner/official-anthem` & `PATCH /api/owner/official-anthem` (`owner` / `admin`) — Configure the Official ONE JUNUBI Anthem banner and stream source.
