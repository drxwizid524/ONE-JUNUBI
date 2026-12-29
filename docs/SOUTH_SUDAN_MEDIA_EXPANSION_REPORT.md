# ONE JUNUBI — South Sudan Media Directory Expansion Report

**Company:** ONE JUNUBI (Cairo, Egypt)  
**Slogan:** ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME  
**Verification Date:** 2026-12-28

---

## 1. Database Growth & Idempotency Verification

- **Users:** `0` (clean production state preserved)
- **Global `universe_items` Total:** **`3,115`** (up from `3,094` — **+21 newly inserted verified South Sudan records**)
- **Total South Sudan records in `universe_items`:** **`105`**
  - `news`: `29`
  - `radio`: `24` (expanded from `17`)
  - `tv`: `19` (expanded from `15`)
  - `music`: `18`
  - `video`: `14`
  - `business`: `1`
- **Idempotency confirmed:** Repeated runs of `seedSouthSudanMediaDirectory(db)` produced `inserted: 0, updated: 21, skippedPreExisting: 32` — zero duplicates created, zero valid pre-existing records removed.

---

## 2. Dedicated South Sudan Hub (All 8 Required Sections)

Implemented in `src/components/SouthSudanHubView.tsx` and linked directly in the main sidebar as **South Sudan Media** (`إعلام جنوب السودان`):

1. **National Television** (`SSBC TV / SSTV`, `SSBC Official Broadcast Portal`)
2. **Commercial Television** (`SSGTV`, `Juba Echo TV`, `Juba TV`, `EBC TV`, `Oxygen HD`, `Al Samra TV`, `South Sudan Media TV`, plus preserved IPTV-Org cluster: `JBS TV`, `Junobna TV`, `Kiss TV`, `SSFF TV`, `360 Africa TV`)
3. **Community & Regional TV** (`South Sudan Air TV (SSATV)`, `SSBC Regional Stations — Wau / Aweil / Malakal / Rumbek`)
4. **News Television** (`SSBC National News Desk`, `SSGTV News Bulletins`)
5. **Entertainment & Music** (`ONE JUNUBI Official Anthem`, `Afrobeats & East Africa Rhythm Live`, `Juba Street Dance`)
6. **Radio Stations** (Verified live MP3 streams + SSMA-registered public, commercial, faith-based & community stations)
7. **Digital Media & Press** (`The City Review`, `The Dawn Newspaper`, `Sudans Post`, `No. 1 Citizen`, `Radio Tamazuj`, `Eye Radio Digital`, `South Sudan Media Authority (SSMA)`)
8. **Online Video Channels** (`@ssbcofficial`, `@SSGTVSouthSudanGlobal`, `@LIVE-SSATV`, `@jubaechotvmedia`, `@RADIOMARIA954`, `@onejunubi`)

---

## 3. Live Playback & Connectivity Audit (Measured 2026-12-28)

### Verified Direct Playable Audio Streams (`HTTP 200 · audio/mpeg`)
| Station | Stream Endpoint | Status | Latency | Notes |
| --- | --- | --- | --- | --- |
| **Eye Radio 98.6 FM Juba** | `https://media.streambrothers.com:8000/stream` | `200 OK` | `337ms` | Direct MP3 stream in Unified Player |
| **96.3 Favour FM Juba** | `https://us5new.listen2myradio.com:2199/listen.php?port=8106&type=ice&mount=live` | `200 OK` | `922ms` | Direct MP3 stream |
| **Hero Radio (South Sudan)** | `https://a2.asurahosting.com:6790/southsudan.mp3` | `200 OK` | `426ms` | Direct MP3 stream |
| **South Sudan Community Radio** | `https://stream2.svrdedicado.org/8056/stream` | `200 OK` | `583ms` | Direct MP3 stream |
| **Afrobeats & East Africa Rhythm Live** | `https://a6.asurahosting.com:8880/radio.mp3` | `200 OK` | `441ms` | Direct MP3 stream |
| **ONE JUNUBI Original Tracks** | `/assets/aistudio/*.mp3` | `200 OK` | Local | Preserved original audio assets |

### Official YouTube Channels & Live Broadcasts (`HTTP 200`)
- **SSBC OFFICIAL** (`https://www.youtube.com/@ssbcofficial`) — `200 / 477ms` (also embedded `q4-oSiDvaLc`)
- **SSGTV News: South Sudan Global** (`https://www.youtube.com/@SSGTVSouthSudanGlobal`) — `200 / 431ms`
- **South Sudan Air TV (SSATV)** (`https://www.youtube.com/@LIVE-SSATV`) — `200 / 423ms`
- **Juba Echo TV** (`https://www.youtube.com/@jubaechotvmedia`) — `200 / 442ms`
- **Radio Maria South Sudan** (`https://www.youtube.com/@RADIOMARIA954`) — `200 / 407ms`
- **ONE JUNUBI Official** (`https://www.youtube.com/@onejunubi`) — `200` (embedded `9ExuECW4hZY`)

### Official Websites & Portals Verified (`HTTP 200`, External Viewing)
- **SSBC Government Portal** (`https://ssbc.gov.ss/`) — `200 / 2160ms`
- **South Sudan Media Authority (SSMA)** (`https://ssma.gov.ss/`) — `200 / 1725ms`
- **Juba Echo TV** (`https://jubaechotv.com.ss/`) — `200 / 1217ms`
- **Juba TV** (`https://jubatvssd.com/`) — `200 / 589ms`
- **EBC TV** (`https://ebcservice.wordpress.com/`) — `200 / 176ms`
- **Eye Radio** (`https://eyeradio.org/`) — `200 / 806ms`
- **Radio Miraya (UNMISS)** (`https://unmiss.unmissions.org/radio-miraya`) — `200 / 1868ms`
- **Capital FM Juba** (`https://capitalfmjuba.com/`) — `200 / 234ms` (Zeno listing `200 / 456ms`)
- **The Radio Community** (`https://theradiocommunity.org/`) — `200 / 319ms` (covers Akol Yam, Mayardit, Singaita, Mingkaman; Zeno pages `200`)
- **Radio South Sudan** (`https://radiosouthsudan.com/`) — `200 / 572ms`
- **Access Radio Yei** (`https://radioyei.org/`) — `200 / 2940ms`
- **Radio Tamazuj** (`https://www.radiotamazuj.org/`) — `200 / 518ms`
- **The City Review** (`https://www.cityreviewss.com/`) — `200 / 311ms`
- **The Dawn Newspaper** (`https://thedawn.com.ss/`) — `200 / 1371ms`
- **Sudans Post** (`https://www.sudanspost.com/`) — `200 / 235ms`
- **One Citizen Daily** (`https://www.onecitizendaily.com/`) — `200 / 236ms`

### Temporarily Unavailable or Unverified (Honestly Marked)
- **SSGTV Website (`southsudanglobal.com`):** Socket error (`UND_ERR_SOCKET`) — official YouTube works `200`.
- **Oxygen HD (`oxygentvss.com`):** Fetch failed (`51ms`).
- **City FM 88.4 Juba (`cityfmjuba.com`):** Fetch failed (`57ms`); Zeno listing `HTTP 404`.
- **Radio Maria Global (`radiomaria.org`):** Timed out (`>7s`) — official YouTube `@RADIOMARIA954` works `200`.
- **Catholic Radio Network (`catholicradionetwork.org`):** Returned `HTTP 500` server error (affects CRN portal links; Zeno page for Bakhita Radio works `200 / 454ms`).
- **Al Samra TV & South Sudan Media TV:** No verified standalone official websites or authorized live streams found.
- **KISS FM (South Sudan), Urban FM 99.5, Nile FM (Malakal), Radio Jonglei 95.9, Rumbek FM 98.0, Kondial FM 97.2 Bentiu, Nhomlaau FM, Spirit FM:** Documented accurately with frequencies & locations; explicitly distinguished from namesakes in other countries (e.g., KISS FM Kigali, Nile FM Cairo).

---

## 4. Discovery Directories Policy

**LyngSat**, **Giniko**, **Elahmad TV**, **TVChannels.LIVE**, **World TV Mobile**, **SatExpat**, and **IPTV-Org** were reviewed strictly as discovery resources — not automatically approved broadcast sources. Every entry was checked directly against its official broadcaster domain or official YouTube channel before being assigned a working status.

---

## 5. Verification Checks

- **Unit Tests:** `51 / 51` passed (`0` failed), including 3 new `southSudanDirectory` integrity & status tests.
- **Production Build (`compile_applet`):** Succeeded.
- **TypeScript Lint (`lint_applet`):** Re-run after fixing `MediaCategory` mapping (`youtube_video` / `youtube_channel`).
- **Note on Live Preview:** A managed dev server restart is required for port `3000` to serve the newest build (due to `DISABLE_HMR=true` and `restart_dev_server` not being exposed in this container).
