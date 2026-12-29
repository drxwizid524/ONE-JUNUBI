# ONE JUNUBI — Unified Systems Integration Architecture

**Company:** ONE JUNUBI · Cairo, Egypt  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Last Audited (UTC):** `2026-12-29`

---

## 1. Current Workspace Findings (Honest Audit)

A full inspection of this workspace (`/app/applet`) confirmed:
- **Present:** **`ONE JUNUBI WORLD`** (unified backend API, SQLite database `data/one_junubi.db`, React/Vite frontend, unified media player, search index, user accounts, social feed, Continue Watching, Owner Studio, analytics, security, and backup/recovery engine).
- **Not Present Inside This Workspace:** Separate `ONE JUNUBI Live Radio` and `ONE JUNUBI Live TV` source repositories/databases are **not** located in `/app/applet`. No fake connection, duplicate database, or fabricated cross-repo sync is claimed.

| System | Status | Evidence / Next Action |
| --- | --- | --- |
| **ONE JUNUBI WORLD** | `CONNECTED AND WORKING` | Unified platform containing Live TV (`1,153` universe + `11` core), Live Radio (`1,039` universe + `8` core), Movies/Series, Music, Sports, News, Accounts, Social, and Owner Studio. |
| **ONE JUNUBI Live Radio** *(external project)* | `AWAITING OWNER AUTHORIZATION` | Shared read-only API is live in code at `GET /api/v1/public/radio`. Provide the Live Radio repository URL/access or update its client to consume this API. |
| **ONE JUNUBI Live TV** *(external project)* | `AWAITING OWNER AUTHORIZATION` | Shared read-only API is live in code at `GET /api/v1/public/tv`. Provide the Live TV repository URL/access or update its client to consume this API. |
| **Central Control System API** | `COMPLETED AND VERIFIED` | `GET /api/v1/control/health` (public) and `GET /api/v1/control/status` (owner/admin RBAC). See `docs/CONTROL_SYSTEM_API.md`. |

---

## 2. Shared Public Directory API (Ready for External Apps)

Both `ONE JUNUBI Live Radio` and `ONE JUNUBI Live TV` can immediately connect to **ONE JUNUBI WORLD** as their single source of truth — preventing duplicate databases, broken URLs, and mismatched logos:

| Endpoint | Method | Access | Purpose |
| --- | --- | --- | --- |
| `/api/v1/version` | `GET` | Public | Platform version, environment (`development` / `production`), schema migration count, and latest migration ID. |
| `/api/v1/public/catalog/summary` | `GET` | Public (`CORS GET`) | Live counts by media domain (`tv`, `radio`, `movie`, `series`, `music`, `news`, `football`, etc.), playable totals, and artwork totals. |
| `/api/v1/public/radio` | `GET` | Public (`CORS GET`) | Paginated approved active Radio stations. Supports `?q=`, `?country=`, `?region=`, `?playableOnly=1`, `?limit=1..100`, `?offset=0`. |
| `/api/v1/public/tv` | `GET` | Public (`CORS GET`) | Paginated approved active TV channels. Supports `?q=`, `?country=`, `?region=`, `?playableOnly=1`, `?limit=1..100`, `?offset=0`. |
| `/api/owner/release-status` | `GET` | Owner / Admin only | Full diagnostics: migrations, backup summary, env secret readiness booleans (never values), systems matrix, and distribution status. |

**Data Hygiene Guarantee:** Public directory endpoints return only approved public catalog metadata (`id`, `title`, `titleAr`, `country`, `countryAr`, `region`, `language`, `subCategory`, `broadcaster`, `sourceProvider`, `sourceUrl`, `playbackUrl`, `playbackKind`, `youtubeId`, `isPlayable`, `isLive`, `streamHealth`, `thumbnailUrl`). Zero user emails, passwords, tokens, sessions, or server secrets are ever exposed.

---

## 3. Recommended Connection Steps Once Repositories Are Shared

1. **Authorize Access:** Share GitHub URLs/permissions for `ONE JUNUBI Live Radio` and `ONE JUNUBI Live TV` (and any existing separate databases to migrate without losing records).
2. **Import Unique Stations Safely (One-Time):** Deduplicate by normalized `(domain, title, source_url)` using `computeUniverseDedupeKey` (`src/shared/universeUtils.ts`) into `universe_items` — never overwrite Owner Studio edits or existing records.
3. **Point Both Apps to Shared API:** Configure `VITE_ONE_JUNUBI_API_BASE` on the sibling apps to read `/api/v1/public/radio` and `/api/v1/public/tv` from the published **ONE JUNUBI WORLD** HTTPS URL.
4. **Unified Accounts (Optional Phase 2):** Once `SESSION_SECRET` and OAuth credentials are configured on production, route SSO login through the central ONE JUNUBI auth service.
5. **Single Owner Studio:** Manage all TV channels, Radio stations, official logos, descriptions, featured highlights, announcements, and backups strictly from **ONE JUNUBI WORLD Owner Studio**.
