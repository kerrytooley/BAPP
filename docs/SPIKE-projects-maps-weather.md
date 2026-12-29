# SPIKE: Projects, Google Maps (+ OS/Land Registry) and Weather integration

> **Status:** draft spike for co-author review. No code changes. Nothing here is decided until it has been reviewed.
>
> **How to read this:**
> - **Part A (Decision guide)** lists *every* option found for each sub-feature, not just the preferred one. Each option is rated for complexity, cost, usefulness and legal/policy risk, and Part A suggests a delivery order that mixes sub-features from different features.
> - **Part B (Research findings)** is the full evidence base, with citations.
>
> Review comments are best left on the PR, one thread per option ID (e.g. `M-3c`, `W-2a`).

*Research date: December 2026. Prices and terms need re-checking before you commit to anything.*

*Codebase citations are plain-text paths taken from `feature/loading-feedback`, which descends from `main` @ `7e60a3d`. That branch changes only loading/haptics UI in a few mobile screens, so line numbers in `apps/mobile/src/screens/**` may be off by a few lines on `main`. Domain, repository, export, rules and privacy-policy citations are the same on both branches.*

---

## Executive summary

BAPP is an Expo SDK 58 / React Native 0.88 app for UK bat emergence and re-entry surveys.[^readme] Its domain model has one flat `Survey` with a postcode string, an uploaded red-line boundary *image*, flight paths stored as normalised `[0,1]` image coordinates, and weather typed in by hand.[^survey-model][^flightpath-model] It has no Project, Site, geographic coordinate, map library or weather API.[^no-maps]

The three features build on each other:
- **Projects** need a reusable geographic **Site**.
- **Maps** supply the Site's lat/lng and boundary.
- **Weather** and **sunset** are computed from the Site's lat/lng.

All three are feasible on iOS and Android with:
- `react-native-maps` (Google provider; the mobile Maps SDK is free and unlimited).
- A Cloud Functions proxy for Places and weather.
- `expo-location` for a one-off GPS fix.
- `suncalc` for offline sunset.

The **biggest blockers are not technical**:
1. **Security rules.** The v1 Firebase rules let any anonymous user read and write every survey.[^rules-loose] Projects plus precise pins would gather protected-species roost locations in one place, so per-project membership rules should come before release.
2. **Google Maps Platform terms.** They limit how long lat/lng returned by Places or Geocoding can be stored, prohibit offline tile prefetching, and leave it unclear whether satellite imagery may be stored in exported reports.[^gmp-terms]
3. **Privacy policy and store disclosures.** The current privacy policy explicitly says the app requests no location permission. It also omits Crashlytics, which already logs survey codes. Both must be updated.[^privacy-policy][^crashlytics-codes]
4. **Data residency.** Firestore's location is fixed once created, and Cloud Functions default to `us-central1`.[^fn-region][^firestore-immutable]

**Recommended order of work:** see [A.3](#a3-suggested-delivery-order). In short:
1. **Quick wins that need no new dependencies:** directions by postcode, and stop logging codes.
2. **Projects core:** includes the admin's choice of exporting one visit or the whole project.
3. **Security and legal gate:** rules v2 and disclosures.
4. **Coordinates:** pin drop, grid reference, sunset, directions by coordinates.
5. **Weather auto-fill.**
6. **Combined project report** and Places search.
7. **Satellite drawing and boundary import.**
8. **Optional extras.**

Sub-features from different features are mixed so that the cheap, high-value pieces (for example directions and sunset) ship long before the hard ones (satellite flight-path drawing).

---

## Contents

**Part A — Decision guide**
- [A.1 Rating scale](#a1-rating-scale)
- [A.2 Options catalogue (all options, rated)](#a2-options-catalogue-all-options-rated)
- [A.3 Suggested delivery order](#a3-suggested-delivery-order)
- [A.4 Decisions needed from reviewers](#a4-decisions-needed-from-reviewers)

**Part B — Research findings**
1. [Current implementation baseline](#1-current-implementation-baseline)
2. [Feature 1 — Projects (and reusable Sites)](#2-feature-1--projects-and-reusable-sites)
3. [Feature 2 — Google Maps, directions, satellite drawing, OS / Land Registry](#3-feature-2--google-maps-directions-satellite-drawing-os--land-registry)
4. [Feature 3 — Weather (and sunset) auto-fill](#4-feature-3--weather-and-sunset-auto-fill)
5. [Cross-cutting: Firebase, offline, security](#5-cross-cutting-firebase-offline-security)
6. [Data policy and legal impact](#6-data-policy-and-legal-impact)
7. [Cost model](#7-cost-model)
8. [Complexity and phased plan](#8-complexity-and-phased-plan)
9. [Open questions and decisions for review](#9-open-questions-and-decisions-for-review)
10. [Confidence assessment](#10-confidence-assessment)
11. [Footnotes](#footnotes)

---

# Part A — Decision guide

## A.1 Rating scale

Each option is rated 1–5 on three axes. Legal and policy risk is shown separately because the brief asked for it specifically.

| Axis | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| **Cx — Complexity** | Hours; no new dependencies | A few days; small, well-known change | About 1–2 weeks, or a new native dependency or Function | About 2–4 weeks; touches many layers | 4+ weeks or high technical risk (unproven library, Fabric bugs) |
| **$ — Cost** (running + paid one-off) | £0 | Under £10/month or a small one-off | £10–50/month, or paid professional (e.g. legal) advice | £50–200/month | Over £200/month |
| **U — Usefulness** | Nice to have | Minor time saving | Clear benefit for some users | Clear benefit for most surveys | Core to the feature, or required |

- **Risk:** legal, policy or data-protection exposure (Low / Med / High). See §6.
- **Score:** `2×U − Cx − $`, from −8 to +8. It is a rough sort key that weights usefulness double and **ignores risk**, so a high score can still have an ❌ verdict when risk rules the option out (e.g. W-2d).
- **Verdict:**

| Symbol | Meaning |
|---|---|
| ✅ | Recommended |
| ➕ | Optional / good later add-on |
| 🔁 | Interim (ship early, replace later) |
| ⏸ | Defer (revisit if a need emerges) |
| ❌ | Avoid (or only with the stated condition) |
| — | Exists today (baseline) |

## A.2 Options catalogue (all options, rated)

### Foundations (F) — prerequisites shared by all three features

| ID | Option | Cx | $ | U | Risk | Score | Verdict | Notes / Part B ref |
|---|---|---|---|---|---|---|---|---|
| F-1 | Stop logging survey codes to Crashlytics; disclose Crashlytics in the privacy policy | 1 | 1 | 3 | Reduces | 4 | ✅ | Codes are credentials today. §6.3 |
| F-2a | Restore the Cloud Functions source (from the sourcemap, or check the unmerged `feature/cloud-report-generation` branch) and set `europe-west2` for new functions | 3 | 1 | 4 | Low | 4 | ✅ | Needed by every proxy and the server export. §1.3 |
| F-2b | Leave the compiled bundle alone and start a new, small functions codebase just for the proxies | 3 | 1 | 3 | Low | 2 | ➕ | Fallback if F-2a stalls; two codebases to deploy |
| F-3a | **Rules v2:** project and survey `members`, a callable Function that exchanges a code for membership, scoped Storage paths | 4 | 1 | 5 | Reduces High | 5 | ✅ | **Must ship before precise coordinates are stored.** §5.3 |
| F-3b | Keep v1 loose rules | 1 | 1 | 1 | High | 0 | ❌ | Tolerable only for Projects without coordinates (Wave 2) |
| F-3c | Real accounts (Sign in with Apple/Google, or email link) plus membership | 5 | 1 | 5 | Reduces | 4 | ➕ | Cross-device admin; easier GDPR rights handling. §9 Q2 |
| F-4a | Keep Firestore where it is; put new Functions in `europe-west2`; document the transfer basis | 1 | 1 | 3 | Med | 4 | ✅ | §6.2 |
| F-4b | Migrate Firestore to London now | 4 | 2 | 2 | Reduces | −2 | ⏸ | Location is immutable, so this means a new database plus migration |
| F-5 | Legal and disclosure pack: privacy policy rewrite, DPIA screening, Play precise-location declaration and Data safety, Apple nutrition label and privacy manifest, attributions page | 2 | 3 | 5 | Required | 5 | ✅ | **Gate before any location feature is released.** §6 |
| F-6 | Strip EXIF GPS from uploaded photos | 2 | 1 | 3 | Reduces | 3 | ✅ | §6.1 |
| F-7a | GPLv3: add a linking exception for proprietary SDKs | 1 | 3 | 4 | Med | 4 | ✅ | Subject to legal advice. §6.5 |
| F-7b | GPLv3: relicense | 1 | 3 | 3 | Med | 2 | ➕ | |
| F-7c | Avoid Google SDKs entirely (MapLibre + Esri) | 4 | 2 | 3 | Low | 0 | ⏸ | Only if F-7a/b are rejected |

### Feature 1 — Projects (P)

| ID | Option | Cx | $ | U | Risk | Score | Verdict | Notes / Part B ref |
|---|---|---|---|---|---|---|---|---|
| P-1a | **Site → Project → Survey (visit)**, with nullable `projectId`/`siteId` on `Survey` | 4 | 1 | 5 | Low | 5 | ✅ | Reusable locations, as the brief asks. §2.2 |
| P-1b | Project only; location lives on the Project (no reusable Site) | 3 | 1 | 4 | Low | 4 | ➕ | Simpler MVP. Extracting Sites later needs a data migration, so add a nullable `siteId` from day one if chosen |
| P-1c | Grouping label only (`projectName` string on Survey, no entity) | 1 | 1 | 2 | Low | 2 | ❌ | No project admin, no project report |
| P-1d | Restructure `Survey` into a multi-visit survey | 5 | 1 | 4 | Low | 2 | ❌ | Breaks every screen, rule and export |
| P-2a | Project-level `adminCode` (reuses `generateUniqueCode`) | 2 | 1 | 4 | Med | 5 | ✅ | Surveyors still join per visit |
| P-2b | Project admin by account (= F-3c) | 5 | 1 | 5 | Low | 4 | ➕ | |
| P-3 | Project screens: create project, list visits, "add visit" pre-filled from the site and previous visit | 3 | 1 | 5 | Low | 6 | ✅ | §2.3 |
| P-4a | Copy surveyor stations from a previous visit (`copyLocationsFromSurvey`) | 2 | 1 | 4 | Low | 5 | ✅ | §2.2 |
| P-4b | Share station documents across visits | 4 | 1 | 4 | Low | 3 | ❌ | Couples delete cascades |
| P-5a | Different surveyors per visit | — | — | 5 | — | — | — | **Already works:** slots are per survey |
| P-5b | Project "people" list for quick name picking | 2 | 1 | 3 | Med | 3 | ➕ | Names visible across visits. §6.6 |
| P-6 | Project entries in recents / home | 2 | 1 | 4 | Low | 5 | ✅ | §2.3 |
| P-7a | **Admin chooses the export scope: "This visit" or "Whole project".** The single-visit report stays exactly as today. | 1 | 1 | 5 | Low | 8 | ✅ | The choice appears only for surveys in a project; standalone surveys are unchanged |
| P-7b | "Whole project" as a **bundle**: zip of the existing per-visit reports plus an index page | 2 | 1 | 3 | Low | 3 | 🔁 | Delivers the choice in Wave 2 without new report code |
| P-7c | "Whole project" as a **combined report**: `ProjectReportModel`, survey-effort table, per-visit weather with provenance, combined site figure, namespaced XLSX sheets | 4 | 1 | 5 | Low | 5 | ✅ | Replaces P-7b. §2.4 |
| P-7d | Server-cached project export (`projects/{id}/exports/latest`) | 4 | 1 | 3 | Low | 1 | ⏸ | Needs F-2a and the cloud-report work |
| P-7e | Visit picker in the project export (include or exclude visits, e.g. abandoned ones) | 2 | 1 | 3 | Low | 3 | ➕ | |
| P-8 | "Public" report variant with generalised coordinates (~1 km), roost positions removed | 3 | 1 | 3 | Reduces | 2 | ➕ | For planning portals. §6.4 |

### Feature 2 — Maps, directions, boundaries (M)

| ID | Option | Cx | $ | U | Risk | Score | Verdict | Notes / Part B ref |
|---|---|---|---|---|---|---|---|---|
| M-1a | **Directions by postcode text** via the keyless Google Maps URL (`destination=<postcode>`) | 1 | 1 | 4 | Low | 6 | ✅ | **Works today, before any coordinates exist.** Rural postcodes can cover a wide area. §3.3 |
| M-1b | Directions by lat/lng (+ `destination_place_id`) | 1 | 1 | 5 | Low | 8 | ✅ | Replaces M-1a once a site has a pin |
| M-1c | Map-app chooser (Apple Maps / Google Maps / Waze) | 2 | 1 | 3 | Low | 3 | ➕ | Needs `LSApplicationQueriesSchemes` and Android `<queries>` |
| M-1d | In-app turn-by-turn (Google Navigation SDK) | 5 | 4 | 2 | Med | −5 | ❌ | |
| M-2a | **`react-native-maps` with `PROVIDER_GOOGLE`** on both platforms | 3 | 1 | 5 | Med | 6 | ✅ | After a 2–3 day spike on RN 0.88 with static frameworks. §3.1 |
| M-2b | `expo-maps` | 2 | 1 | 3 | Low | 3 | ➕ | Fallback if the M-2a spike fails. Apple Maps on iOS; needs iOS 17+ |
| M-2c | `@rnmapbox/maps` | 4 | 2 | 4 | Med | 2 | ⏸ | Real offline packs, but no Google Places on it |
| M-2d | MapLibre + licensed imagery or OS tiles | 4 | 3 | 3 | Med | −1 | ❌ | Only if F-7c is chosen |
| M-3a | Site location as postcode text | — | — | 3 | — | — | — | Today |
| M-3b | **Pin drop / drag on a map** | 2 | 1 | 5 | Med | 7 | ✅ | No API billing; the pin is user-generated data |
| M-3c | Places search (Autocomplete + Details) via an App Check proxy | 3 | 1 | 4 | Med | 4 | ✅ | Later wave; stays within the free 10k Details per month; 30-day lat/lng rule. §3.2, §3.4 |
| M-3d | Google Geocoding of the postcode to centre the map | 2 | 1 | 3 | Med | 3 | ➕ | Same 30-day caching rule |
| M-3e | Open postcode-centroid dataset (e.g. ONS Postcode Directory / postcodes.io) to centre the map | 2 | 1 | 3 | Low | 3 | ➕ | **Not researched; verify the licence** |
| M-3f | OS Places API | 3 | 3 | 3 | Low | 0 | ⏸ | Outside the OS free credit |
| M-3g | "Use my location" (`expo-location`, foreground one-off) | 2 | 1 | 3 | Med | 3 | ➕ | Adds the permission prompt, store declarations and privacy wording |
| M-4 | OS grid reference from coordinates (`geodesy` `OsGridRef`, 8-figure) | 1 | 1 | 4 | Low | 6 | ✅ | §2.4 item 7 |
| M-5 | Surveyor stations as geo pins (`Location.geoPosition`) | 2 | 1 | 3 | Med | 3 | ➕ | |
| M-6a | Red line as an uploaded image | — | — | 4 | — | — | — | Today. Keep as the offline fallback |
| M-6b | HMLR title plan PDF uploaded as the boundary image | 1 | 2 | 3 | Low | 3 | ➕ | Works today (£7 per title); just guidance in the UI |
| M-6c | **Import KML/GeoJSON** from the consultant's GIS | 3 | 1 | 4 | Low | 4 | ✅ | §3.8 |
| M-6d | Draw the red-line polygon on satellite (draggable vertices) | 4 | 1 | 4 | Med | 3 | ➕ | Tracing over Google imagery is a ToS grey area. §3.4 |
| M-6e | Snap to an HMLR INSPIRE parcel (server-side ingest + point query) | 4 | 2 | 3 | Low | 0 | ⏸ | Indicative boundaries only; England and Wales only |
| M-6f | OS NGD feature boundaries | 4 | 3 | 2 | Low | −3 | ❌ | |
| M-6g | planning.data.gov.uk application boundaries | 3 | 1 | 1 | Low | −2 | ❌ | Dataset is flagged as not ready |
| M-7 | Flight paths on satellite (`'map'` surface, lat/lng points) | 5 | 1 | 4 | Med | 2 | ➕ | Highest-risk item (Fabric overlay bugs, gestures), so deliberately late. §3.5 |
| M-8a | Offline: keep the image surfaces plus a vector-only fallback | 2 | 1 | 5 | Low | 7 | ✅ | **Mandatory if M-7 ships.** §3.6 |
| M-8b | Offline: Mapbox offline packs | 4 | 3 | 4 | Med | 1 | ⏸ | |
| M-8c | Offline: prefetch Google tiles | — | — | — | High | — | ❌ | Prohibited by the Google terms |
| M-9A | Report figure: Google Static Maps stored in the zip | 3 | 1 | 4 | High | 4 | ❌ | Only with written clearance from Google. §3.7 |
| M-9B | Report figure: hotlinked signed Static Maps URL | 2 | 1 | 2 | Med | 1 | ❌ | Needs connectivity; exposes the key |
| M-9C | Report figure: Esri World Imagery static map | 3 | 2 | 4 | Low | 3 | ➕ | Esri allows static maps in client reports |
| M-9D | **Report figure: vector-only** (red line, stations, paths) | 3 | 1 | 4 | Low | 4 | ✅ | |
| M-9E | Report figure: uploaded boundary image | — | — | 3 | — | — | — | Today |
| M-10 | Separate OS basemap viewer | 3 | 2 | 2 | Low | −1 | ❌ | Cannot be mixed with Google content |

### Feature 3 — Weather and sunset (W)

| ID | Option | Cx | $ | U | Risk | Score | Verdict | Notes / Part B ref |
|---|---|---|---|---|---|---|---|---|
| W-1 | **Sunset / sunrise from coordinates** with `suncalc` (offline, free) | 1 | 1 | 5 | Low | 8 | ✅ | Pre-fills the manual field. §4.5 |
| W-2a | **Apple WeatherKit** via proxy (free with the Apple Developer Program, 500k calls/month, works for Android users too) | 3 | 1 | 5 | Med | 6 | ✅ | Recommended **free** provider. Attribution required; storage terms not yet read. §4.6 |
| W-2b | Met Office DataHub (free 360 calls/day) | 2 | 1 | 4 | Low | 5 | ➕ | UK authoritative, but probably no cloud cover (stays manual) |
| W-2c | OpenWeatherMap One Call (1,000 calls/day free; card required) | 3 | 1 | 4 | Med | 4 | ➕ | ODbL share-alike needs checking |
| W-2d | Open-Meteo **free** tier | 2 | 1 | 5 | High | 7 | ❌ | Non-commercial only. Usable only with Open-Meteo's written OK |
| W-2e | Open-Meteo **paid** Standard (~$29/month, unconfirmed) | 2 | 3 | 5 | Low | 5 | ➕ | Best paid fallback; all five fields; UKV 2 km model |
| W-2f | Google Weather API | 2 | 1 | 4 | High | 5 | ❌ | Terms restrict storing values |
| W-2g | Manual entry only | — | — | — | — | — | — | Today. Remains the fallback |
| W-3a | Call the provider directly from the device | 2 | 1 | 3 | Med | 3 | ➕ | Only viable for keyed free tiers (e.g. Met Office); impossible for WeatherKit |
| W-3b | **Cloud Function proxy** with App Check (`europe-west2`) | 3 | 1 | 5 | Low | 6 | ✅ | §4.4 |
| W-3c | Proxy plus a Firestore cache by geohash and hour | 4 | 1 | 2 | Low | −1 | ⏸ | Only worthwhile at scale |
| W-4a | **Weather for the Site's coordinates** (no permission prompt) | 1 | 1 | 5 | Low | 8 | ✅ | |
| W-4b | Weather for the device GPS position | 2 | 1 | 2 | Med | 1 | ⏸ | |
| W-5 | Provenance metadata (`source`, `provider`, `fetchedAt`, overridden fields) | 2 | 1 | 4 | Reduces | 5 | ✅ | Feeds the report columns |
| W-6 | Connectivity hint plus a 5 s timeout, then the manual fallback (or manual by choice) | 2 | 1 | 5 | Low | 7 | ✅ | |
| W-7 | Soft BCT condition warnings | 2 | 1 | 3 | Low | 3 | ➕ | Verify thresholds against the primary guidelines first |
| W-8 | Backfill historical weather on reconnect | 3 | 2 | 3 | Low | 1 | ⏸ | |
| W-9 | Suggested end-of-survey rain minutes | 3 | 1 | 2 | Low | 0 | ⏸ | No provider gives this directly |
| W-10 | Show cloud in oktas as well as % | 1 | 1 | 3 | Low | 4 | ➕ | |

## A.3 Suggested delivery order

The waves interleave sub-features across the three features. Each wave ships something usable. The ordering principle:
1. Free, simple wins first.
2. Anything that stores **precise coordinates** waits for the security and legal gate (Wave 3).
3. The riskiest map work comes last.

> **Change from the first draft of this research:** Projects (Wave 2) now go *before* rules v2. Projects without coordinates add little new sensitivity, because postcodes are already stored. Rules v2 becomes a hard gate for *coordinates* instead. New collections still need rules at v1 parity, because Firestore denies unknown collections by default.

```mermaid
flowchart LR
  W1["Wave 1: Quick wins<br/>F-1, M-1a, F-2a"] --> W2["Wave 2: Projects core<br/>P-1a, P-2a, P-3, P-4a, P-6, P-7a + P-7b"]
  W1 --> W3["Wave 3: Security and legal gate<br/>F-3a, F-5, F-6, F-4a, F-7a"]
  W2 --> W4
  W3 --> W4["Wave 4: Coordinates unlock<br/>M-2a spike, M-3b, M-4, M-1b, W-1"]
  W4 --> W5["Wave 5: Weather auto-fill<br/>W-2a, W-3b, W-4a, W-5, W-6, W-7"]
  W4 --> W6["Wave 6: Combined report and search<br/>P-7c, M-3c"]
  W5 --> W6
  W6 --> W7["Wave 7: Advanced mapping<br/>M-6c, M-7 + M-8a, M-9D, M-5"]
  W7 --> W8["Wave 8: Optional extras<br/>M-9C, M-6d/e, W-8, P-8, F-3c, ..."]
```

| Wave | Contents (IDs) | Size | Why here | Unlocks |
|---|---|---|---|---|
| **1. Quick wins** | F-1 stop logging codes; **M-1a directions by postcode**; F-2a restore functions source (runs in parallel; enabling work) | S | No new dependencies, no new permissions; immediate field value | Server work in Waves 3–6 |
| **2. Projects core** | P-1a model (Site holds name and postcode; coordinates nullable); P-2a; P-3; P-4a; P-6; **P-7a export-scope choice** with **P-7b bundle** as the interim "whole project" | M–L | Highest organisational value; no location data yet | Grouping for weather, sunset and the combined report |
| **3. Security and legal gate** | F-3a rules v2; F-5 disclosures pack; F-6 EXIF strip; F-4a region decision; F-7a licence decision | L (part non-code) | **Must land before precise coordinates are stored or released.** Can be built alongside Wave 2 | Wave 4 release |
| **4. Coordinates unlock** | Time-boxed M-2a spike (fall back to M-2b); **M-3b pin drop**; **M-4 grid reference**; **M-1b directions by coordinates**; **W-1 sunset/sunrise** | M | One small map screen unlocks four cheap wins | Weather and map features |
| **5. Weather auto-fill** | W-2a WeatherKit (or W-2b/W-2e per the A.4 decision); W-3b; W-4a; W-5; W-6; W-7 | M | Needs coordinates and a Function; free provider | Weather provenance in reports |
| **6. Combined report and search** | **P-7c combined project report** (replaces P-7b behind the same choice); M-3c Places search | L | The report now has grid references, sunset and weather provenance to show | |
| **7. Advanced mapping** | M-6c KML/GeoJSON import; M-7 satellite flight paths **with** M-8a offline fallback; M-9D vector figures; M-5 station pins | L–XL | Highest technical risk; benefits from the settled data model | |
| **8. Optional extras** | Pick by demand: M-9C Esri figure; M-6d draw red line; M-6e INSPIRE snap; M-1c app chooser; M-3g "use my location"; W-8 backfill; W-10 oktas; P-5b people list; P-7e visit picker; P-8 public variant; F-3c accounts; P-7d server export | varies | Each is independent and individually rated above | |

**Avoid (unless circumstances change):** P-1c, P-1d, P-4b, M-1d, M-2d, M-6f, M-6g, M-8c, M-9A (without written clearance), M-9B, M-10, W-2d (without written permission), W-2f, F-3b (once coordinates exist).

## A.4 Decisions needed from reviewers

1. **P-1a vs P-1b:** a reusable Site entity now, or a Project-only MVP?
2. **P-7:** confirm that the admin chooses between "This visit" and "Whole project". Is the interim P-7b bundle worth shipping, or wait for P-7c?
3. **W-2:** WeatherKit (free, heavy attribution) vs Met Office (free, no cloud) vs Open-Meteo paid (~$29/month, all fields)?
4. **M-3c:** is Places search needed at all, given pin drop and postcode centring?
5. **F-3a vs F-3c:** code-based membership now, or invest in real accounts?
6. **F-7:** GPLv3 handling for the Google SDKs (legal advice needed).
7. **M-9:** vector-only report figures by default, or pursue Esri or Google clearance for imagery?
8. The remaining open questions in [§9](#9-open-questions-and-decisions-for-review).

---

# Part B — Research findings

## 1. Current implementation baseline

### 1.1 Architecture

```mermaid
graph TD
  subgraph Mobile["apps/mobile (Expo 58, RN 0.88, new arch)"]
    UI[Admin / Surveyor screens] --> Ctx[SurveyServiceProvider / useSurveyService]
    Ctx --> SS[SurveyService - packages/domain]
    UI --> EXP[Client export: assembleSurveyExport -> zip -> share sheet]
  end
  SS --> Ports[Repository interfaces - packages/domain/repositories]
  Ports --> FB[Firebase repos - packages/repository]
  Ports --> MEM[In-memory repos - tests/default]
  FB --> FS[(Firestore: surveys + locations/surveyors/observations subcollections)]
  FB --> ST[(Storage: boundary + location media)]
  FS -. triggers .-> CF[Cloud Functions bundle only - functions/lib/index.js]
  CF --> RPT[(surveys/id/exports/latest + reports/*.zip)]
  EXP --> PKG[packages/export: normalize -> HTML + XLSX + media]
  CF --> PKG
```

- **Monorepo:** pnpm 9.15.9. It contains `apps/mobile` and the packages `@bapp/domain` (pure TS models, services and validation), `@bapp/repository` (Firebase and in-memory adapters) and `@bapp/export` (HTML, XLSX and zip). There are also `firebase/`, `functions/`, `e2e/` and `docs/`.[^layout]
- **Ports-and-adapters wiring:** `SurveyService` takes five repositories plus a validator. It is built in two places, `createInMemorySurveyService` and `createFirebaseSurveyService`.[^service-wiring]
- **PR rules:** the PR template requires that all writes go through `SurveyService`, that new fields are nullable, and that the `data` bag is used for extensible fields.[^pr-template]

### 1.2 Relevant domain model today

```ts
// packages/domain/src/models/survey.ts:3-30
export type SurveyStatus = 'draft' | 'active' | 'completed';
export interface Weather { temperature: string, cloudCover: string, humidity: string, wind: string, rain: string }
export interface Survey {
  id: string; adminCode: string; surveyorCode: string;
  name: string | null; postcode: string | null;
  date: Date | null; sunsetTime: Date | null; startTime: Date | null; endTime: Date | null;
  boundary: MediaAsset | null; status: SurveyStatus;
  startWeather: Weather | null; endWeather: Weather | null;
  data: Record<string, unknown>; createdAt: Date; updatedAt: Date;
}
```
[^survey-model]

| Concept | Today | Implication |
|---|---|---|
| Site location | `postcode` string, checked only by a UK regex. No geocoding.[^postcode] | A new geographic Site entity is needed. |
| Red-line boundary | `Survey.boundary: MediaAsset`, an uploaded PNG/JPEG/PDF. The step is optional.[^upload-rlb] | Keep it as the offline/fallback surface. |
| Location (surveyor position) | `Location.boundaryPosition {x,y}`, normalised to the boundary image.[^location-model] | Add an optional `geo` position. |
| Flight paths | `Observation.flightPaths: FlightPath[]` with `surface: 'boundary' \| 'frontView'` and points `{x,y}` in [0,1].[^flightpath-model] | Add a `'map'` surface whose points are lat/lng. |
| Surveyors | Per-survey slots (`surveyId`, `name`, `isLead`). They are not user identities.[^surveyor-model] | "Different surveyors per survey" already works. |
| Roles | Admin and surveyor are just two 6-character codes on top of anonymous auth.[^codes][^anon-auth] | Projects need a project-level admin credential. |
| Weather | Start and end snapshots stored as strings, entered manually by the lead surveyor.[^weather-screen] | Auto-fill must produce strings that pass `validateWeather`. |
| Sunset | Entered manually on `CreateSurvey`.[^create-survey] | Can be computed from lat/lng with `suncalc`. |
| Recents | AsyncStorage `bapp.recentSurveys.v1`, keyed by `(surveyId, role)`, kept 90 days.[^recents] | Needs project entries. |

### 1.3 Things the research found that differ from expectations

- **Functions source is missing.** `functions/` contains only a compiled 2.2 MB esbuild bundle (`lib/index.js`) and its sourcemap. The bundle references files such as `packages/repository/src/mapping/survey-docs.ts` and an export `fingerprint` that do not exist in the working tree. `firebase/firebase.json` has no `functions` block.[^functions-missing] **Server-side changes, such as project exports or a weather or Places proxy, need the functions source restored or rewritten first.**
- **No `exportThrottles`.** No `exportThrottles` collection, and no function-only rules for `reports/**` or `exports`, exist in the current `firestore.rules` or `storage.rules`. Both files are fully open to any signed-in user.[^rules-loose] One stored repository memory claims otherwise and should be treated as stale.
- **Two export paths.** The mobile app exports locally, assembling the zip on the device and opening the share sheet. The bundled Cloud Functions also build `exports/latest` zips on completion or on request, but no client code calls that path today.[^export-paths]

---

## 2. Feature 1 — Projects (and reusable Sites)

### 2.1 Domain need

UK practice under the Bat Conservation Trust (BCT) Good Practice Guidelines (Collins 2023, 4th edition):
- Low suitability needs about 1 visit, moderate 2 and high 3.
- Visits fall between May and September, with at least one between May and August.
- Moderate and high suitability need a mix of dusk emergence and dawn re-entry surveys, spread across the season.[^bct-visits]

Reports present:
- A **survey-effort table** with one row per visit.
- A **weather block for each visit**.
- Sunset or sunrise times, surveyor numbers and positions.
- A site location as address plus OS grid reference.
- A red-line figure and results maps.[^report-contents]

So a "Project" is the unit a consultant reports on, and each existing `Survey` is a **visit**. The few competitor tools found (Ecobat, a Survey123-based bat app) model a persistent site or roost with repeat visits. That supports a **Site → Project → Survey (visit)** shape.[^competitors]

### 2.2 Proposed data model

```mermaid
erDiagram
  SITE ||--o{ PROJECT : "reused by"
  PROJECT ||--o{ SURVEY : "groups (visits)"
  SITE ||--o{ SURVEY : "denormalised siteId"
  SURVEY ||--o{ LOCATION : has
  SURVEY ||--o{ SURVEYOR : "slots (differ per visit)"
  SURVEY ||--o{ OBSERVATION : has
  LOCATION ||--o{ OBSERVATION : at
  SITE {
    string id
    string name
    LatLng centre
    string placeId "Google place_id (cacheable)"
    string postcode
    string address
    string osGridRef "derived, 8-fig"
    LatLng[][] redLine "user-drawn/imported polygon"
    string boundarySource "drawn|imported|inspire"
    MediaAsset boundaryImage "optional legacy image"
  }
  PROJECT {
    string id
    string adminCode
    string name
    string siteId
    string clientRef
    string roostSuitability "low|moderate|high"
    string status
  }
  SURVEY {
    string projectId "nullable - existing surveys stay standalone"
    string siteId "nullable, copied from project"
    string visitType "dusk|dawn"
    WeatherMeta startWeatherMeta
    WeatherMeta endWeatherMeta
  }
```

**Design notes:**
- **Nullable `projectId` and `siteId` on `Survey`** keep every existing survey working as a standalone survey. This follows the PR template rule that new fields are nullable.[^pr-template]
- **`sites/{id}` as a top-level collection** makes a location reusable across projects, which the brief asks for. The fields to store need care because of the Google terms (§3.4):
  - `placeId` may be cached indefinitely.
  - Places or Geocoding lat/lng may only be cached for 30 days.
  - A pin the user drops or adjusts is user-generated data.
- **Surveyors stay per survey.** Different surveyors on each visit already works because `Surveyor.surveyId` scopes each slot. A project-level "people" list would be an optional convenience for picking names. It would raise the privacy question in §6.6.
- **`Location` (surveyor station) is per survey today.** Stations are often reused across visits. Add `copyLocationsFromSurvey(sourceSurveyId)` to `SurveyService` rather than sharing documents, which avoids cross-survey coupling in the delete cascade.
- **Codes.** Give the Project its own `adminCode`, reusing `generateUniqueCode`.[^codes] Surveyors keep joining per-survey codes, so subcontracted surveyors see only the visit they are on.

### 2.3 Firestore layout and repository changes

| Item | Change | Evidence |
|---|---|---|
| New collections | `projects/{id}`, `sites/{id}` (top-level) | Current rules match only `/surveys/**`, so **new collections are denied by default** until rules are added.[^rules-loose] |
| Survey query | `where('projectId','==',id)` on `surveys`. A single-field equality needs no composite index. | [^firebase-offline-new-entity] |
| Repositories | Add the `ProjectRepository` and `SiteRepository` ports in `packages/domain/src/repositories`, in-memory versions, and Firebase versions that follow the `queueWrite` + `readOwnWrite` + `getDocsCacheFirst` pattern. Wire them in **both** service factories. | [^firebase-offline-new-entity][^service-wiring] |
| Context | Add a `ProjectContext { project, site, surveys: SurveyContext[] }` rather than widening `SurveyContext`. `subscribeSurveyContext` emits only once 4 listeners are loaded (`loaded.size < 4`), so adding to it is fiddly. | [^survey-context] |
| Delete cascade | Survey deletion loops over `SUBCOLLECTIONS = ['locations','surveyors','observations']`. A project delete must either cascade surveys or detach them (`projectId = null`). Sites are reference-counted and never cascade-deleted. | [^survey-context] |
| Recents | Add a `"project"` role, or a separate `bapp.recentProjects.v1` key. `RecentSurvey` holds only `surveyId`, `role`, `name` and `postcode`. | [^recents] |
| UI | Add a project/site picker at the top of `CreateSurvey`, saved through `updateSurvey`. Add a new `ProjectStatusScreen` that lists visits. The existing chain CreateSurvey → SaveAdminCode → UploadRedLineBoundary → AddSurveyor → Review → ShareCode is reused for each visit. | [^create-survey] |

### 2.4 Impact on reporting

The whole export pipeline assumes **one survey**:
- `normalizeReport(context: SurveyContext)` takes a single context.
- `ReportModel` has a single `survey`, and surveyors are numbered 1..n per survey.
- XLSX sheets are `Overview`, `Surveyor {n} - {name}` and `Chronological`.
- Figure IDs are `boundary` and `loc_{id}`.
- The bundled server export caches per `surveys/{id}/exports/latest` using a fingerprint over survey, locations, surveyors and observations only.[^report-model][^fingerprint]

**Admin chooses the export scope (A.2 P-7):**
- When a survey belongs to a project, the export screen asks "**This visit**" or "**Whole project (all visits)**".
- "This visit" is today's single-survey report, unchanged, so every existing test and output still applies.
- Standalone surveys (no `projectId`) skip the question.
- "Whole project" can ship first as a bundle of per-visit reports plus an index page (P-7b). The combined report below (P-7c) then replaces it behind the same choice.
- The zip name and title page should make the scope obvious, e.g. `BAPP-<project>-visit-<date>.zip` vs `BAPP-<project>-all-visits.zip`.

**Changes for a combined project report (P-7c):**
1. **New `ProjectReportModel`.** It holds the project, the site, and `visits: ReportModel[]`. Each visit's model is built by the existing `normalizeReport`, so per-survey tests stay valid.
2. **Survey-effort sheet.** One row per visit: date, dusk or dawn, sunset or sunrise, start and end, number of surveyors, surveyor names, start and end weather, conditions-compliance flags. This is what reviewers check "line by line".[^report-contents]
3. **Weather sheet.** A table per visit, with **provenance columns** (manual, auto, model, provider, fetched-at). Optionally show cloud in **oktas** as well as %, since consultant reports often use oktas.[^report-contents][^oktas]
4. **Namespacing.** Prefix figure IDs and sheet names by visit (e.g. `v2_loc_{id}`, `V2 Surveyor 1 - Name`). Keep the 31-character XLSX sheet name limit.[^report-model]
5. **Combined map figure.** Collect all visits' `'map'`-surface flight paths on one site figure, with a per-visit toggle. The HTML runtime already supports path-group toggles.[^report-model]
6. **Server cache.** Use `projects/{id}/exports/latest` with a fingerprint that combines the member survey fingerprints, `site.updatedAt` and `project.updatedAt`. Add delete triggers for project deletion and for a survey leaving a project. The current trigger handles survey deletion only.[^fingerprint]
7. **Site location block.** Address, postcode and an 8-figure OS grid reference (10 m). Reports use 8 or 10 figures.[^gridref-practice] Converting with `geodesy`'s `OsGridRef` (Helmert) is accurate to about 4–5 m, which is enough for 8 figures. 10-figure precision would need OSTN15.[^geodesy]
8. **Sensitive-location handling.** Add an option to produce a "public" variant with roost-level positions generalised, for example to 1 km. This matches how BCT shares NBMP data (§6.4).[^bct-sharing]

### 2.5 Offline

Firestore's offline cache and fire-and-forget `queueWrite` already let surveys be created offline. Code-uniqueness checks swallow lookup failures, so offline creation still works.[^offline][^codes] Projects and Sites can use the same pattern.

**Caveat:** a project created offline on one device is invisible to other devices until it syncs. Joining by code needs the server, because `fallbackToCache:false` is set on code lookups.[^offline]

---

## 3. Feature 2 — Google Maps, directions, satellite drawing, OS / Land Registry

### 3.1 Library choice (iOS + Android)

| Option | Verdict |
|---|---|
| **react-native-maps 1.29.11** (Expo-recommended; Expo config plugin; `PROVIDER_GOOGLE` on both platforms; `mapType="satellite"/"hybrid"`; Polyline, Polygon, draggable Marker) | **Recommended.** It gives the same Google basemap on both platforms, which matters for flight-path drawing.[^rnmaps][^rnmaps-expo] |
| expo-maps | Rejected. It uses Apple Maps on iOS and Google on Android, needs iOS 17+, and some tap callbacks need iOS 18.[^gmaps-libs] |
| @rnmapbox/maps / MapLibre | Real offline tile packs. They cannot display Google Places results (Google ToS §3.2.3(e)), and MapLibre needs a licensed imagery source.[^gmaps-libs][^gmp-terms] |

**Integration risks to spike first:**
- `react-native-maps` is tested against RN 0.83. Its peer range is ≥0.76, so RN 0.88 is untested.[^rnmaps-expo]
- iOS Google pods with `useFrameworks: "static"`: dynamic frameworks are known to break. Static frameworks reportedly work, but this has not been verified on SDK 58.[^gmaps-libs]
- **Open Fabric bugs:**
  - #5932: Android overlays don't paint, or leave "ghost" shapes.
  - #5930: iOS polygon disappears when `zIndex` changes.
  - #5899: two Google MapViews on iOS block gestures.[^rnmaps-expo][^gmaps-libs]
- `app.json` is static JSON. Convert it to `app.config.ts` so per-profile keys can be injected. The native folders are prebuilt, so plugin changes need a re-prebuild or manual edits to `Info.plist`/`AndroidManifest.xml`.[^mobile-config]
- Jest needs a mock for maps and location, like the existing Firebase mock. E2E (Appium) must handle location permission dialogs.[^mobile-testing]

### 3.2 Site selection: search or drop a pin

```mermaid
sequenceDiagram
  participant A as Admin (CreateSurvey / New Site)
  participant App as Mobile app
  participant CF as Cloud Function (europe-west2, App Check)
  participant G as Google Places API (New)
  A->>App: type "Manor Farm, Lewes"
  App->>CF: placesAutocomplete(query, sessionToken)
  CF->>G: POST places:autocomplete (includedRegionCodes=["gb"])
  G-->>CF: suggestions (placeId, text)
  CF-->>App: suggestions
  A->>App: choose suggestion
  App->>CF: placeDetails(placeId, sessionToken, fieldMask=id,location)
  CF->>G: Place Details Essentials
  G-->>App: location (lat/lng)
  App->>A: map centred, draggable pin
  A->>App: adjust pin / confirm (user-generated coordinate)
  App->>App: store Site {placeId, centre(user-confirmed), postcode, osGridRef}
```

- **Places API (New)** has no official RN SDK, so use REST.[^places]
  - Firebase App Check is supported only by the native Places SDKs, not by REST.[^gmaps-appcheck]
  - So proxy autocomplete and details through a Cloud Function that **enforces App Check**. This keeps the server key off the device.
- **Session tokens:**
  - Generate a fresh UUID per search, from the first keystroke until Place Details.
  - Autocomplete requests in a session are then free, and you pay only for Place Details with the field mask `id,location`: 10k free per month, then $5 per 1,000.[^places][^gmp-pricing]
- **Pin drop without search:** a long-press or draggable marker on the map costs nothing beyond the free mobile SDK.
- **Postcode route:** keep the existing postcode field. A postcode can centre the map, which gives a cheaper and ToS-simpler option than Google geocoding. OS Places API is one source (paid outside the OS £1,000 credit).[^os-plans] An open postcode dataset would also work; it was not researched here.

### 3.3 Directions ("pop out" to maps)

Use the universal, keyless and unbilled URL as the primary option:
`https://www.google.com/maps/dir/?api=1&destination=LAT,LNG&travelmode=driving` (add `&destination_place_id=` when known).[^maps-urls]

| Platform | Fallback |
|---|---|
| iOS | Apple Maps: `https://maps.apple.com/?daddr=LAT,LNG&dirflg=d` (legacy), or the iOS 18.4+ unified form `https://maps.apple.com/directions?destination=LAT,LNG&mode=driving`.[^apple-urls] |
| iOS + Google app detection | Add `comgooglemaps` to `LSApplicationQueriesSchemes`. The app has none today.[^mobile-config] |
| Android | `google.navigation:q=LAT,LNG&mode=d` or `geo:` intents. API 30+ needs a `<queries>` entry, according to the subagent's background knowledge (not confirmed in docs).[^apple-urls] |

This is the cheapest and most valuable piece of the maps feature. It needs no SDK and no key, and it works as soon as a Site has coordinates. Put a "Directions" button on `CodeConfirmationScreen`, `WelcomeBackScreen` and `SurveyStatusScreen`.

### 3.4 Google Maps Platform terms that shape the design

| Constraint | Source | Design response |
|---|---|---|
| `place_id` may be cached indefinitely. | SST A.3 | Store `placeId` on the Site. |
| Lat/lng from Places or Geocoding may be cached for **at most 30 days**. Geocoding results may be kept indefinitely only for per-end-user features, isolated per user. | SST B.6.3, B.15.3 | Store the **user-confirmed pin** as the Site centre: the admin always confirms or drags it. Get legal confirmation that a user-placed pin is not "Google Maps Content".[^gmp-terms] |
| Places content may not be shown on a non-Google map. | ToS §3.2.3(e) | Do not mix Places search with MapLibre, Mapbox or OS basemaps. |
| No tracing or digitising features from satellite imagery. The examples given are roads, buildings and utility lines. | ToS §3.2.3(c) | Hand-drawing flight paths is our own data. Tracing a **site boundary** over Google satellite is a grey area; take legal advice, or offer boundary import from OS or INSPIRE instead.[^gmp-terms] |
| No prefetching or offline tile downloads. The Map Tiles API forbids offline use. | ToS §3.2.3(a), Tiles policy | Google maps cannot be the offline drawing surface (§3.6). |
| Static Maps images stored in exported deliverables | The terms do not say. "No storing or exporting outside the Services" weighs against it. Google's consumer Geo Guidelines allow printing in business reports, but steer apps to Maps Platform. | Treat as **unresolved risk**. See the options in §3.7.[^gmp-terms] |
| Attribution and end-user terms | ToS §3.2.2 | Keep the Google logo. BAPP's terms must link the Google Maps End User Additional Terms and Google Privacy Policy.[^gmp-terms] |
| EEA terms (from 8 Jul 2025) | EEA FAQ | Apply only to an EEA billing address. A UK sole trader is under the standard terms.[^gmp-terms] |
| Saving `takeSnapshot` images of Google tiles | iOS and Android SDK policies | Don't do it.[^rnmaps-expo] |

### 3.5 Drawing flight paths and red lines on satellite

The existing drawing stack has three layers:
- **`FlightPathCanvas`:** uses `Gesture.Pan()` and `runOnJS`, normalises points to the image size, and stores landscape images rotated.
- **`flight-path-groups.ts`:** a hard-coded `SURFACES = ['boundary','frontView']` and one path per observation per surface.
- **Export:** draws SVG polylines in `viewBox 0 0 1 1` over an `<img>`.[^flightpath-code]

**Proposed changes:**

1. **Domain.** Extend `FlightPathSurface` to `'boundary' | 'frontView' | 'map'`. Make `FlightPath` a discriminated union: map paths carry `coords: {lat,lng}[]` and image paths keep `points: {x,y}[]`. Add `'map'` to `SURFACES`; the rest of the grouping logic is already generic.[^flightpath-code]
2. **Location.** Add `geoPosition: {lat,lng} | null` alongside `boundaryPosition`.
3. **Mobile drawing component.** Add a new `MapFlightPathCanvas`:
   - `MapView` with `mapType="satellite"`, the Site red line as a `Polygon`, and station markers.
   - A "draw mode" that disables map pan and captures a `Gesture.Pan()`. Screen points are converted with `MapView.coordinateForPoint`, the inverse of the `pointForCoordinate` the subagent cited (to be confirmed in the typings).
   - The finished stroke is simplified (e.g. Douglas–Peucker) before saving.
   - **Red-line editing** uses draggable vertex `Marker`s over a non-editable `Polygon`. There is no built-in polygon editor.[^rnmaps-expo]
4. **Places to change.** The hard-wired surface choices in `AddObservationScreen` (image selection, group filter), `SurveySummaryScreen`, `ObservationSummary`, and the export's `ReportFigureKind`, `ReportObservation.overheadPath`/`frontViewPath`, `build-xlsx` path columns, and `html/runtime.ts` `copyImage()`. Then regenerate `runtime-source.generated.ts`.[^flightpath-code]
5. **Projection.** The export overlays normalised x,y on an image. For a map figure, project lat/lng to Web Mercator pixel space using the same centre, zoom and size as the base image.[^flightpath-code]
6. **Area and centroid.** Use `@turf/area` and `@turf/centroid` (note: the centroid is the vertex mean), with GeoJSON `[lng,lat]` order.[^turf]

### 3.6 Offline compatibility of maps

- Google SDKs show **only** tiles already in their cache. Prefetching is prohibited.[^gmp-terms]
- Surveys are at dusk and dawn, often rural with poor signal. **Keep the existing image surfaces as the offline fallback:**
  1. When the Site is created online, the admin may **also** upload or keep a boundary image, as today.
  2. In the field, the surveyor draws on the `'map'` surface if tiles are available. Otherwise they draw on `'boundary'` (image) or on a plain background with the red-line polygon and station positions drawn as vectors only. That geometry is our own data and needs no tiles.[^gmp-offline]
  3. Show a "satellite unavailable offline" banner. Firestore queues writes as usual.
- If true offline basemaps become essential, the route is Mapbox (offline packs; 25k MAU free, then $4 per 1,000 MAU) or MapLibre with licensed imagery. That means **dropping Google Places on those maps**.[^gmaps-libs]
- **Device GPS works offline**, with a slower first fix and a clear sky needed. `getLastKnownPositionAsync` gives a quick cached position.[^expo-location]

### 3.7 Satellite imagery in exported reports: options

| Option | Legal | Effort | Notes |
|---|---|---|---|
| A. Google Static Maps fetched server-side and embedded in the zip | **Unclear, risk.** Get written clarification from Google Sales.[^gmp-terms] | Medium | 640×640 max (1280 at scale=2). $2 per 1,000 after 10k free per month.[^gmp-pricing] |
| B. Hotlink a signed Static Maps URL in the HTML (image not stored) | Lower risk | Low | Needs connectivity when viewed. The key is exposed in the export, so use a separate, quota-capped, signed key.[^gmaps-appcheck] |
| C. **Esri World Imagery static map** | Esri states static maps are allowed in "a report for a client".[^esri] | Medium | Can't be combined with Google Places content on the same map. Fine as a separate export figure built from our own lat/lng. |
| D. Vector-only figure (red line, stations, paths on a plain or OS OpenData background) | Low risk. OS OpenData needs attribution. | Low–Medium | Always available. A good default. |
| E. Keep the user-uploaded boundary image (today's approach) | The user is responsible. | None | Already implemented. |

**Recommendation:** ship **D + E** first. Add **C** (or A after written clearance) as an optional "aerial figure".

### 3.8 OS Maps and HM Land Registry boundaries

| Source | What it gives | Licence / cost | Fit |
|---|---|---|---|
| **HMLR INSPIRE Index Polygons** | Registered freehold parcel polygons, England & Wales | Free, OGL v3. **Indicative / general boundaries, not legal boundaries.** No polygons for unregistered land.[^inspire] | Good "snap to parcel" starting point for a red line. Ingest server-side and query by point in a Function. Not a legal boundary. |
| HMLR title plan / register | Official PDF | £7 each online (fees may have changed)[^hmlr-fees] | Manual. Can be uploaded as today's boundary image. |
| HMLR National Polygon Service | Includes leasehold | Paid, price not found[^inspire] | Later, if needed. |
| **OS Data Hub** | Maps API / Vector Tiles (OpenData styles free), NGD Features (£0.19 per request), NGD Tiles premium (£0.0331 per map view), OS Places (outside the credit) | OpenData plan free. Premium plan gets £1,000 per month free credit. Development mode free.[^os-plans] | Basemap or addresses. **Premium cached data must not be kept more than 24 h**, so no offline packs.[^os-plans] |
| Planning Data (planning.data.gov.uk) planning-application boundaries | Red lines | OGL, but flagged "**incomplete and not yet ready for use**"[^planning-data] | Not usable yet. |
| Registers of Scotland | Scottish cadastre | Not researched | Out of scope for v1. |

**Key constraints:**
- **Do not overlay OS tiles on a Google map.** The Google terms forbid mixing its content with third-party maps.[^gmp-terms]
- OS data would need its own MapLibre or `UrlTile` map view, or be used only as geometry such as an imported polygon. That geometry can then be drawn on Google as *our* vector data once licensing allows it. Confirm with OS whether derived polygons may be displayed on Google.
- **Attribution text needed:** "Contains OS data © Crown copyright and database right [year]" and the OGL / HMLR attribution. BAPP has no attributions page or NOTICE file today.[^licences]
- **Pragmatic approach.** Let the admin:
  1. Draw the red line on satellite.
  2. Import KML or GeoJSON exported from the consultant's GIS.
  3. Later, "snap to INSPIRE parcel".

  Store `boundarySource` so reports can state the boundary's provenance and its limitations.

---

## 4. Feature 3 — Weather (and sunset) auto-fill

### 4.1 Current flow

`WeatherConditionsScreen` (`type: start | end`, `mode: resume | edit`) has five `useState<string>` fields, pre-filled from `context.survey.startWeather`/`endWeather`. It validates with `validateWeather` and saves with `updateSurvey({ startWeather | endWeather })`.[^weather-screen]

Validation (`WEATHER_RULES`):
- Temperature: −20 to 45 °C.
- Cloud and humidity: 0–100 %.
- Wind: integer Beaufort 0–12.
- Rain at start: Wet/Dry. Rain at end: integer minutes.[^weather-rules]

Weather objects are stored whole, so two devices editing weather at once is last-write-wins.[^offline]

### 4.2 Provider comparison

| Provider | Fields available for our five | Price | Commercial / storage terms | Verdict |
|---|---|---|---|---|
| **Open-Meteo** (paid customer API; `models=ukmo_seamless` gives the UKV 2 km model) | `temperature_2m`, `relative_humidity_2m`, `cloud_cover`, `wind_speed_10m` (`wind_speed_unit=ms`), `precipitation`/`rain`, `weather_code`. "Current" is 15-minute model data.[^openmeteo] | Free tier is **non-commercial only**. Standard plan is ~$29/month for 1M calls (third-party figure, unconfirmed). Historical APIs need Professional.[^openmeteo-pricing] | CC BY 4.0: storing and redistributing with attribution is fine. **UKMO-model data is CC BY-SA 4.0** (share-alike), so check that.[^openmeteo] | **Best paid option** (W-2e). It has all five fields. The free tier is ruled out for commercial use (W-2d). |
| **Met Office Weather DataHub** (Global Spot) | Temperature, humidity, wind, precipitation amount and probability. **Cloud cover probably not available.**[^metoffice] | Free 360 calls/day. £9–£437 per month tiers.[^metoffice] | A perpetual licence to use and publish, per a third-party quote. Official terms were not read. | Good UK-authoritative alternative, but lacks cloud. |
| OpenWeatherMap One Call | `temp`, `humidity`, `clouds`, `wind_speed` (m/s), `rain.1h`. Minutely precipitation for the next hour.[^owm] | 1,000 calls/day free, then $0.0015 per call.[^weather-providers] | ODbL share-alike; needs legal check. | Viable. History back to 1979 is useful for backfill. |
| Apple WeatherKit (REST) | Temperature °C, humidity 0–1, windSpeed km/h, precipitationIntensity, cloudCover[^weatherkit] | 500k calls/month with the Apple Developer Program[^weather-providers] | Mandatory Apple Weather mark and legal link. Storage terms not read. A JWT is needed, so it must go through the server. | **Recommended free option** (W-2a). Works on both platforms via the proxy. Heavy attribution requirement. |
| Google Weather API | Current, 24 h history, forecast | 10k free, then $0.15 per 1,000[^gmp-pricing] | **Storing outside the services is restricted.** It conflicts with saving values on survey records.[^weather-providers] | **Not recommended.** |

**Caveats on accuracy:**
- All providers give **model or nowcast output at 1–11 km resolution, not on-site observations**. Cloud and rain are the weakest fields.[^weather-providers]
- The **end-of-survey "rain minutes"** is a duration no provider supplies directly. Open-Meteo 15-minute precipitation is the closest, but the parameter names are unverified. Keep it manual, or offer a suggested value.[^openmeteo]

### 4.3 Mapping provider data to BAPP fields

| BAPP field | Mapping |
|---|---|
| temperature | `round(temp_c, 1)` as a string |
| cloudCover | `round(cloud_pct)`. Optional okta display: `round(pct/100*8)`, with 0 % = 0, >0 = at least 1, and <100 % capped at 7.[^oktas] |
| humidity | `round(rh_pct)` (×100 for WeatherKit) |
| wind | m/s to Beaufort using WMO lower bounds 0.5, 2.1, 3.6, 5.7, 8.7, 11.3, 14.4, 17.5, 21.0, 24.7, 28.8, 32.9 (derived from the Met Office knots table)[^beaufort] |
| rain (start) | "Wet" if current precipitation > ~0.1 mm/h, else "Dry" (threshold to be agreed) |
| rain (end, minutes) | Manual. Optionally suggest a value from summed 15-minute precipitation slots across start→end. |

### 4.4 Architecture

```mermaid
sequenceDiagram
  participant L as Lead surveyor (WeatherConditionsScreen)
  participant App as App
  participant Net as expo-network / fetch timeout
  participant CF as getCurrentWeather (Cloud Function, europe-west2, App Check)
  participant Cache as Firestore weatherCache/{geohash5}_{hour}
  participant P as Provider (example: Open-Meteo; same flow for WeatherKit)
  L->>App: opens Start weather
  App->>Net: online?
  alt online & site has lat/lng
    App->>CF: {siteLatLng rounded ~0.05°, time}
    CF->>Cache: hit?
    alt miss
      CF->>P: current=...&models=ukmo_seamless&wind_speed_unit=ms
      P-->>CF: values
      CF->>Cache: store (TTL)
    end
    CF-->>App: values + provider + model + fetchedAt
    App->>L: pre-filled fields labelled "Auto (model) - please confirm"
  else offline / timeout / user chooses manual
    App->>L: blank manual fields (today's behaviour)
  end
  L->>App: confirm / edit -> Save
  App->>App: updateSurvey({startWeather: strings, data/meta: provenance})
```

- **Proxy, not direct calls.** The commercial key stays server-side, App Check protects the endpoint, and a per-location per-hour cache cuts calls.[^weather-providers]
  - The functions bundle sets no region, so it defaults to us-central1.[^fn-region] Deploy new functions in **europe-west2**.
- **Use the Site's lat/lng, not device GPS, by default.** This minimises data and needs no permission prompt.
  - Device GPS (`expo-location`, foreground only, a one-off `getCurrentPositionAsync`) is optional, for sites without a pin or as a check of "on site".
  - Handle Android coarse-only and iOS `reduced` accuracy.[^expo-location]
- **Connectivity detection.** None exists today.[^offline] Add `expo-network` (or NetInfo), but treat it as a hint. A short fetch timeout (e.g. 5 s) followed by a manual fallback is the real guard.[^netinfo]
- **Provenance.** Keep `Weather` as five strings for backward compatibility. Add a nullable `startWeatherMeta`/`endWeatherMeta`, or use the `data` bag:

  ```ts
  { source: 'manual' | 'auto-current' | 'auto-backfill', provider?: 'open-meteo',
    model?: 'ukmo_seamless', fetchedAt?: Date, location?: {lat,lng}, raw?: {...},
    overriddenFields?: (keyof Weather)[] }
  ```

  This feeds the report provenance columns and the fingerprint.
- **Backfill (optional).** When the device reconnects, offer historical values for the recorded time, labelled `auto-backfill`. Open-Meteo history needs the Professional plan. OpenWeather has a 1979+ timeline.[^openmeteo-pricing][^owm]
- **Soft BCT warnings.** The guidance is ~10 °C or more at sunset, no heavy or persistent rain, and low wind. **Thresholds are not verified against the primary PDF**, so show warnings rather than blocking.[^bct-weather]

### 4.5 Sunset and sunrise

`CreateSurvey` asks for sunset manually today.[^create-survey] With a Site lat/lng, `suncalc` v2.x `getTimes(date, lat, lng)` computes sunset and sunrise fully offline, with no key.[^suncalc]
- Pre-fill sunset for dusk visits and sunrise for dawn visits, and keep them editable.
- Use the existing `surveySchedule()` day-rollover logic.[^survey-model]
- Note that suncalc v2 is ESM with `import * as SunCalc`.

### 4.6 What can be done completely free

| Option | Free allowance | Catch |
|---|---|---|
| **Apple WeatherKit** (W-2a) | 500k calls/month, included in the Apple Developer Program membership BAPP already needs for iOS | Needs a Cloud Function to sign the JWT (Android users are then served too). The Apple Weather mark and legal link must be shown. Storage terms not yet read. |
| Met Office DataHub (W-2b) | 360 calls/day | The app can call it directly. A leaked key risks only the quota, not a bill. Cloud cover is probably unavailable, so it stays manual. Official terms not read. |
| OpenWeatherMap One Call (W-2c) | 1,000 calls/day | Card on file. ODbL share-alike licence needs a legal check before storing values in reports. |
| Open-Meteo free tier (W-2d) | Unlimited-ish, no key | **Non-commercial only.** A free app used by paid consultants is a grey area, so only use it with written confirmation. |
| Google Weather API (W-2f) | 10k/month | Not suitable: its terms restrict storing the values. |

**Also free whatever the provider:**
- Sunset and sunrise (`suncalc`, offline).
- The Beaufort and okta conversions (plain code).
- The manual entry screen as the fallback.
- Cloud Functions usage at BAPP's volumes should sit inside the Firebase Blaze free quota.

At about 2 calls per survey, every free tier above covers projected usage many times over.

**Caveats that apply to all providers:**
- Every provider returns modelled conditions, not on-site measurements, so the lead surveyor must confirm the values.
- End-of-survey rain minutes stay manual.

---

## 5. Cross-cutting: Firebase, offline, security

### 5.1 Current Firebase facts

**SDK and auth**
- `@react-native-firebase/*` ^22.4.0, using the modular API.[^firebase-sdk]
- Auth is anonymous only.
- App Check is on: Play Integrity on Android, App Attest with DeviceCheck fallback on iOS.[^appcheck]
- Crashlytics records the UID and logs survey codes in plain text.[^crashlytics-codes]

**Rules and indexes**
- The rules are wide open to any signed-in user, and Storage paths are open too.[^rules-loose]
- `firestore.indexes.json` has only collection-group field overrides.[^rules-loose]

**Offline behaviour**
- There is no explicit persistence config, so the RNFB default applies.
- Writes use `queueWrite` (fire-and-forget) and `readOwnWrite` polling.
- Reads go through `getDocCacheFirst`.
- Concurrent edits are last-write-wins.[^offline]
- Media has a durable upload queue at `documentDirectory/bapp-pending-uploads/`.[^offline]

**Not yet in place**
- No region is configured. Functions default to us-central1, and Firestore's location is immutable after creation, so moving to London (europe-west2) means a new database or project plus a migration.[^fn-region][^firestore-immutable]
- The architecture doc proposes an `expiresAt` 30-day TTL and a GDPR Storage sweep. **Neither is implemented.**[^retention]

### 5.2 What the new features add

| Area | Projects | Maps | Weather |
|---|---|---|---|
| Firestore | `projects`, `sites`, `surveys.projectId/siteId` | `sites.redLine`, `observations.flightPaths[surface=map].coords`, `locations.geoPosition` | `*WeatherMeta`, `weatherCache` (function-only) |
| Functions | Project export, cascade triggers | `placesAutocomplete`, `placeDetails`, optional static-map or INSPIRE lookup | `getCurrentWeather` |
| Secrets | – | Server Places key, Static Maps signing secret; restricted mobile SDK keys in `app.config.ts`/EAS env | Provider key |
| Rules | New `match` blocks (denied by default today) | – | Deny client writes to `weatherCache` |
| Offline | Queued creates; join needs server | Tiles unavailable; vector or image fallback; GPS works | Manual fallback; optional backfill |

### 5.3 Security prerequisite: v2 membership rules

The architecture doc already sketches v2 as accounts plus per-survey `members` and `adminUid`. It states that survey codes "gate nothing at the rules layer" and that cross-survey confidentiality of roost locations is only contained by v2.[^v2-rules]

Projects make this more urgent:
- A project gathers several visits, precise site pins, red-line polygons, satellite paths and surveyor names in one place.
- Today any anonymous caller can enumerate all `locations`, `surveyors` and `observations` through the collection-group read rules.[^rules-loose]

**Recommendation:** implement **project-scoped membership** before shipping precise coordinates:
- `projects/{id}.members{uid: role}`.
- Surveys inherit membership from their project, or keep per-survey members for subcontractors.
- Joining by code is exchanged for membership through a callable Function. Codes become invitations, not authorisation.
- Remove the collection-group open reads. Scope Storage paths per project or survey. Location media is not survey-scoped today.[^firebase-readme]

---

## 6. Data policy and legal impact

> These are not legal opinions. They are research findings for review by a qualified adviser. Several items below were found only in search snippets, as marked in the footnotes.

### 6.1 Personal data and lawful basis (UK GDPR / DPA 2018 / DUAA 2025)

- **What counts as personal data.** A precise pin or boundary on a residential property, linked to an identifiable owner or occupier, is personal data. So are surveyor names and any device GPS. The safe default is to treat Site data as personal data (subagent's assessment).[^legal]
- **Lawful basis.** The new "recognised legitimate interest" basis under DUAA (in force from 5 Feb 2026) covers a narrow set of purposes and is unlikely to fit. Use **contract** for users' own data and **legitimate interests** (Art 6(1)(f), with a documented balancing test) for site and owner data.[^legal]
- **DPIA.** The ICO's mandatory DPIA triggers include *tracking* geolocation, and processing where a breach could endanger health or safety.
  - A one-off GPS fix with no tracking probably doesn't meet the mandatory trigger.
  - A **short DPIA or screening record is still advisable**, given precise pins combined with protected-species roosts.[^ico-dpia]
- **Data minimisation:**
  - Store Site coordinates, never surveyor tracks.
  - Use a one-off GPS fix only.
  - Send **rounded** coordinates to weather providers (~0.05° is enough for 1–11 km models).
  - Strip EXIF GPS from photos. It is probably preserved today; no stripping code exists.[^exif]
- **Retention.** The privacy policy says data is kept "as long as your account or survey remains active". The designed 30-day TTL and Storage sweep are not implemented.[^privacy-policy][^retention] Projects make "survey completed" a weaker end point. Define retention at **project** closure, and cascade it to visits, sites (if unreferenced), exports and media.

### 6.2 International transfers and region

- Google is a **processor** under the Firebase DPA. Transfers rely on the Data Privacy Framework (DPF) UK Extension, with Standard Contractual Clauses (SCCs) as fallback. This comes from a secondary summary; check the primary DPA.[^firebase-dpa]
- Google has a DPF participant entry. **UK Extension status was not confirmed.**[^dpf]
- Firestore location cannot be changed after creation.[^firestore-immutable] Deploying new Functions (Places and weather proxies, project export) in `europe-west2` is easy. Moving the existing data is a migration.

### 6.3 New recipients and disclosures

| Recipient | Role | Data sent | Action |
|---|---|---|---|
| Google Maps Platform | **Independent controller** under the Maps Controller-Controller Data Protection Terms[^maps-controller] | Device IP, map viewport, search text, place IDs | Name it in the privacy policy, link the Maps End User Additional Terms and Google Privacy Policy (ToS §3.2.2)[^gmp-terms] |
| Weather provider | Recipient or processor (check terms) | Rounded lat/lng (from Function egress, not device IP, if proxied) | Name in the privacy policy, add to transfer analysis |
| OS / HMLR | Data licensors | Tile and feature requests | Attribution page |
| Crashlytics (existing) | Processor | UID, device info, **survey codes in breadcrumbs** | Already undisclosed. Disclose it, and stop logging codes.[^crashlytics-codes] |

**Required document and store updates:**
- **Privacy policy.** It currently says there is no location permission, that the App "does not track your device's background GPS location", and that Firebase is the only processor.[^privacy-policy] Rewrite the permissions, processors, retention and region sections.
- **Google Play.**
  - Foreground-only location with a prominent in-app disclosure.
  - `ACCESS_FINE_LOCATION` needs a Play Console declaration, mandatory from **27 Jan 2027**.
  - Never request background location.
  - Data safety: "Approximate" if coarse, "Precise" if fine; include SDK collection.[^play-location][^play-datasafety]
- **Apple.**
  - Add `NSLocationWhenInUseUsageDescription`. The Google Maps iOS SDK requires it even if location is never read.[^gmaps-libs]
  - Update the privacy nutrition label: Precise Location, linked to the user if tied to the UID.
  - Update `PrivacyInfo.xcprivacy`. Expo notes that static CocoaPods manifests aren't parsed correctly, so app-level declarations may be needed.[^apple-privacy]
- **Attribution / licences page.** Add attribution for Google (logo stays in the map), "Contains OS data © Crown copyright…", OGL (HMLR), "Weather data by Open-Meteo.com" linked next to displayed data, and the Apple Weather mark if WeatherKit is used.[^openmeteo][^weatherkit][^licences]

### 6.4 Protected-species sensitivity

Bat roosts are protected:
- The Habitats Regulations 2017 make damaging or destroying a roost an offence.
- The Wildlife and Countryside Act 1981 adds disturbance offences.
- The statutory text was not retrieved.[^legal]

BCT's own data sharing practice:
- Public NBN Atlas records are generalised to a 10 m grid with no personal information.
- Partners "must not publish site locations at resolutions greater than 1 km" for National Bat Monitoring Programme (NBMP) data.[^bct-sharing]
- Ecologists often put precise roost locations in confidential appendices (unverified practice).[^gridref-practice]

**Design implications:**
1. Precise geometry should be visible only to project members, which needs the v2 rules.
2. Add an export option for a "public / planning-portal" version with generalised coordinates.
3. Never put roost coordinates in Crashlytics logs, analytics or weather requests. Use the site centroid only.
4. Shared projects across subcontracted companies need confidentiality terms in the BAPP terms of use. The CIEEM code of conduct was not retrieved.

### 6.5 Licensing / IP

- **GPLv3 vs proprietary SDKs.** BAPP is GPLv3.[^licences] Bundling the proprietary Google Maps SDK in a GPLv3 app is a known compatibility concern. The GPL "system library" exception may not cover it.
  - As sole copyright holder, the owner can add a linking exception or relicense.
  - Get advice. Also note the privacy policy footer says "All rights reserved", which is inconsistent with GPLv3.[^legal][^licences]
- **Google imagery in reports.** Unresolved; see §3.7.
- **OS Premium data.** Not cached beyond 24 h, so no offline packs.[^os-plans]
- **INSPIRE polygons.** OGL, indicative only. Reports must say "indicative boundary, not a legal boundary".[^inspire]
- **Weather licences.** Open-Meteo CC BY 4.0 (UKMO-model data CC BY-SA 4.0) and OpenWeather ODbL are share-alike or attribution licences. Storing values on records is allowed with attribution. Check whether share-alike applies to the exported reports.[^openmeteo][^weather-providers]

### 6.6 Multi-surveyor projects

- **Different surveyors per visit**, possibly from different companies:
  - Show surveyor names only to members of that project.
  - Tell surveyors at join time that their name will appear in project reports (Art 13/14 transparency).[^legal]
- **Controller split.** Decide early. If consultancies invite their own staff, the consultancy may be the controller and BAPP its processor. That would need a DPA template and changes BAPP's obligations.[^legal]

### 6.7 Drones

Bat "flight paths" are not drone flights. If drone imagery capture is ever added, CAA rules apply: Flyer ID for drones ≥100 g; Operator ID for ≥250 g, or ≥100 g with a camera. Images of people and homes would add further data protection duties.[^caa]

---

## 7. Cost model

Assumption: **500 surveys per month, 150 new sites per month** (illustrative).

| Item | Unit price (after free cap) | Free cap per month | Est. usage | Est. monthly cost |
|---|---|---|---|---|
| Maps SDK Android/iOS (dynamic, satellite) | – | **Unlimited** | any | **$0**[^gmp-pricing] |
| Places Autocomplete (with session) | Session usage free | Unlimited | ~150 sessions | $0 |
| Place Details Essentials (`location`) | $5 per 1k | 10,000 | ~150 | $0 |
| Geocoding (if used) | $5 per 1k | 10,000 | low | $0 |
| Static Maps (if option A/B) | $2 per 1k | 10,000 | ~500–1,500 | $0 |
| Maps URLs (directions) | – | keyless | any | $0[^maps-urls] |
| Open-Meteo Standard (commercial) | ~$29 per month (unconfirmed) | – | ~1,000 calls | ~$29[^openmeteo-pricing] |
| Met Office DataHub (alternative) | £9+ tiers | 360 calls per day | ~35 per day | £0 |
| WeatherKit (alternative) | – | 500k per month with $99 per year Apple membership | ~1,000 | $0 (already a member) |
| OS Data Hub | £0.19 per NGD feature request; £0.0331 per premium map view | £1,000 premium credit; OpenData free | low | £0 |
| HMLR INSPIRE | – | free | – | £0 (plus ingest and storage effort) |
| Cloud Functions + Firestore (proxy + cache) | Firebase Blaze | Generous free tier | ~3k invocations | ≈$0–5 |

**Cost risk is low**. The main financial risk is a **leaked or unrestricted key**. Mitigations:
- Restrict mobile keys by package plus SHA-1, or by bundle ID.
- Keep server keys only in Function secrets.
- Set per-API quotas.
- Sign Static Maps requests.[^gmaps-appcheck]

---

## 8. Complexity and phased plan

> The **delivery order in [A.3](#a3-suggested-delivery-order) replaces the sequencing below.** The table and chart are kept for their dependency and risk detail.

| # | Work item | Complexity | Depends on | Main risks |
|---|---|---|---|---|
| 0 | Restore functions source and set the region (europe-west2 for new functions) | M | – | Bundle is out of sync with the repo[^functions-missing] |
| 1 | Auth and rules v2 (project and survey members, callable code exchange, Storage scoping) | L | 0 | Offline joining; migrating existing surveys |
| 2 | Site + Project domain, repos (in-memory + Firebase), service, UI, recents | M–L | 1 (for release) | Delete cascades; ProjectContext subscriptions |
| 3 | Site pin drop + Places search via proxy; postcode centre; OS grid ref (`geodesy`) | M | 0, 2 | RN-maps on RN 0.88 and static frameworks; ToS 30-day lat/lng rule |
| 4 | Directions deep links | S | 2/3 (coords) | Few |
| 5 | Sunset and sunrise via `suncalc` | S | 3 | ESM import |
| 6 | Weather proxy + auto-fill + provenance + BCT soft warnings | M | 0, 3 | Model accuracy; licence share-alike |
| 7 | `'map'` flight-path surface + red-line polygon editing on satellite | L | 3 | Fabric overlay bugs; gesture vs map pan; offline fallback UX |
| 8 | Project report (effort table, per-visit weather, combined map figure, namespacing, server cache) | L | 2, 6, 7 | Single-survey assumptions throughout `@bapp/export` |
| 9 | Report imagery (vector default; Esri or Google static optional) | M | 7, 8 | Google terms |
| 10 | Boundary import (GeoJSON/KML) then INSPIRE snap | M → L | 7 | Indicative boundaries; dataset size; E&W only |
| 11 | Privacy policy, DPIA, store forms, attributions page, stop logging codes, EXIF strip | M (non-code heavy) | before release of 3/6 | Legal review |

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  title Indicative sequencing (relative)
  section Foundations
  Functions source + region       :a0, 2027-01-04, 10d
  Rules/auth v2                   :a1, after a0, 20d
  Legal/doc updates (ongoing)     :a11, 2027-01-04, 60d
  section Projects
  Site+Project model/UI           :a2, after a0, 20d
  section Maps
  Pin drop + Places proxy         :a3, after a2, 12d
  Directions links                :a4, after a3, 3d
  Map flight paths + red line     :a7, after a3, 25d
  Boundary import / INSPIRE       :a10, after a7, 15d
  section Weather
  Sunset (suncalc)                :a5, after a3, 3d
  Weather proxy + autofill        :a6, after a3, 12d
  section Reporting
  Project report                  :a8, after a7, 20d
  Report imagery                  :a9, after a8, 10d
```

**Testing approach (existing tooling):**
- **Domain and repository:** vitest in `packages/*`, using the in-memory repositories as fakes.
- **Mobile:** Jest 30 with `jest-expo`. Add mocks for `react-native-maps`, `expo-location` and `expo-network` next to `tests/jest/firebaseMock.ts`.
- **E2E:** WebdriverIO + Appium against Firebase emulators. It is local only and not in CI. The existing Toxiproxy "patchy-signal" scenarios are a ready harness for testing the weather offline fallback.[^mobile-testing][^offline]
- **Not in CI today:**
  - Cloud Function tests: none exist.
  - Security-rules tests.

  Both are needed for items 0, 1, 6 and 8.[^export-tests]

---

## 9. Open questions and decisions for review

1. **Hierarchy naming.** Is it "Project → Survey (visit)" with a reusable "Site"? Or should a Project be the site itself, making Sites unnecessary? The brief asks for location reuse across projects, so this report assumes separate Sites.
2. **Who is the admin of a project?** Is it one device or person (code), or real accounts? Real accounts make v2 rules, cross-device admin and GDPR rights requests much easier.
3. **Controller model.** Is BAPP the controller for all data, or a processor for consultancies?
4. **Google imagery in exports.** Seek written clarification from Google, or default to vector-only and Esri figures?
5. **Weather provider** (see §4.6 and A.2 W-2).
   - WeatherKit is the recommended free option.
   - Open-Meteo paid has all fields; check the CC BY-SA implications for UKMO data.
   - Met Office has no cloud cover.
   - WeatherKit is free for Apple members but has heavy attribution requirements.
6. **Device GPS.** Is it needed at all? Using the Site lat/lng avoids the permission, Play declaration and DPIA "tracking" questions.
7. **Scotland.** Registers of Scotland boundaries were not researched.
8. **Firestore region migration.** Is moving to London worth doing now, before more data accumulates?
9. **GPLv3 licensing.** Add a linking exception or relicense before shipping the Google SDK?
10. **BCT thresholds.** Confirm the exact weather and spacing guidance from the primary 4th edition PDF before coding warnings.

---

## 10. Confidence assessment

**High confidence (verified in the repo by the subagents, with file and line citations):**
- The current domain model, services, screens, navigation and export pipeline.
- The loose rules, anonymous auth, App Check and offline patterns.
- No maps, location or weather code exists.
- The privacy policy content, Crashlytics code logging, and the GPLv3 licence.

**Medium–high (official vendor pages):**
- Google Maps Platform prices and free caps.
- The Places session model.
- The 30-day lat/lng caching rule, the non-Google-map restriction, and the offline prefetch ban.
- Maps URLs being keyless.
- expo-location behaviour.
- react-native-maps 1.29.11 features and its open Fabric issues.
- OS Data Hub plan structure and the NGD prices.
- INSPIRE OGL / indicative status.
- Open-Meteo terms and attribution.
- Met Office DataHub tiers.
- OpenWeather fields and pricing.
- WeatherKit quota and attribution.
- The Beaufort table.
- Firestore location immutability.

**Medium / unverified (secondary sources, search snippets, or the subagents' own knowledge):**
- The Open-Meteo Standard price (~$29).
- Met Office field names and whether cloud cover is available.
- WeatherKit JWT details and storage terms.
- BCT numeric thresholds and visit spacing.
- Esri terms beyond static maps.
- The PECR treatment of GPS.
- Apple privacy manifest key names.
- The GPL vs SDK analysis.
- Google's UK Extension status.
- The CIEEM, NBN and statute text.
- RN-maps on RN 0.88 with static frameworks, and whether `takeSnapshot` still exists.

**Unresolved:**
- Whether Google Static Maps imagery may be stored in exported deliverables.
- Whether tracing a site boundary over Google satellite counts as prohibited "derivation".
- Whether a user-confirmed pin escapes the 30-day caching rule.

**Assumptions made:**
- "Flight paths" means bat flight paths, not drone flights.
- The deployment is the UK (England and Wales primarily), with a UK billing account (non-EEA Google terms).
- Volumes are small (hundreds of surveys per month).
- Existing standalone surveys must keep working.

**Export throttling exists only on an unmerged branch:** on `main` there are no function-only export rules and no `exportThrottles`; the rules are fully open.[^rules-loose][^functions-missing] Those controls appear only on the unmerged `feature/cloud-report-generation` branch (`firebase/README.md`). If that branch merges first, the export parts of §2.4 and §5 should be re-checked against it.

---

## Footnotes

[^readme]: `README.md:1-12` ("a mobile application for completing ecological bat surveys"); `README.md:16-26` (admin journey, lead surveyor records weather).
[^survey-model]: `packages/domain/src/models/survey.ts:3-30` (Survey, Weather); `:32-48`, `:58-74` (`applySurveyDefaults`), `:93-105` (`surveySchedule`), `:107-119` (UpdateSurveyInput).
[^flightpath-model]: `packages/domain/src/models/observation.ts:12` (`FlightPathSurface = 'boundary' | 'frontView'`); `packages/domain/src/models/flight-path-groups.ts:1-30` (line 3 `SURFACES`).
[^no-maps]: Greps of `apps/mobile/src` and `packages/*/src` for `react-native-maps`, `expo-location`, `geolocation`, `mapbox`, `postcodes.io`, `geocod*` and `Linking.openURL` found no matches; `apps/mobile/package.json` dependencies.
[^rules-loose]: `firebase/firestore.rules:1-29` (`allow read, write: if request.auth != null` on `/surveys/**`; collection-group reads at 19-27); `firebase/storage.rules:6-8` (`match /{allPaths=**} { allow read, write: if request.auth != null; }`); `firebase/firestore.indexes.json` (`"indexes": []`, fieldOverrides only).
[^gmp-terms]: Google Maps Platform Terms §3.2.2, §3.2.3(a)(b)(c)(e) — https://cloud.google.com/maps-platform/terms ; Service Specific Terms A.3, B.6.3.1–B.6.3.2, B.15.3, B.16.1 — https://cloud.google.com/maps-platform/terms/maps-service-terms ; Map Tiles policies — https://developers.google.com/maps/documentation/tile/policies ; Geo Guidelines — https://about.google/brand-resource-center/products-and-services/geo-guidelines/ ; EEA FAQ — https://developers.google.com/maps/comms/eea/faq
[^privacy-policy]: `privacy-policy.html/privacy-policy.html:49-62` (controller), `:65-80` (data collected; "does not track your device's background GPS location"), `:82-87` (camera and photos permissions only), `:97-104` (Firebase, no region), `:106-118` (shared backend not partitioned), `:127-132` (retention), `:134-149` (rights).
[^crashlytics-codes]: `apps/mobile/src/services/crashReporting.ts:5-9,58-62` (`setUserId` with Firebase UID); `apps/mobile/src/screens/Surveyor/InputCodeScreen.tsx:34,38`; `apps/mobile/src/screens/Admin/AdminCodeScreen.tsx:44` (codes logged in plain text).
[^fn-region]: `functions/lib/index.js:~44413` (`setGlobalOptions({ memory: "1GiB", timeoutSeconds: 300, maxInstances: 5 })`, no region → us-central1 default); `packages/repository/src/FIREBASE_ARCHITECTURE.md:375` (suggests europe-west2, not configured).
[^firestore-immutable]: Firebase, Cloud Firestore locations — https://firebase.google.com/docs/firestore/locations
[^layout]: Repo layout: `apps/mobile`, `packages/{domain,repository,export}`, `firebase/`, `functions/`, `e2e/`, `docs/`; `package.json` (`packageManager` pnpm 9.15.9); `pnpm-workspace.yaml`.
[^service-wiring]: `apps/mobile/src/services/surveyServiceContext.ts:12-33` (in-memory service and context); `apps/mobile/src/services/firebaseSurveyService.ts:41-97` (Firebase service construction); `apps/mobile/App.tsx:42,83`; `packages/domain/src/services/survey-service.ts:31-38`.
[^pr-template]: `.github/pull_request_template.md:1-11`.
[^postcode]: `packages/domain/src/field-rules.ts:105-110` (`UK_POSTCODE` regex, `validatePostcode`).
[^upload-rlb]: `apps/mobile/src/screens/Admin/UploadRedLineBoundaryScreen.tsx` (Continue/Skip; `handleSkip`); `apps/mobile/src/components/Interactive/DocumentUpload.tsx:47-52` (accepts png/jpeg/pdf).
[^location-model]: `packages/domain/src/models/location.ts:3-5,19-31`.
[^surveyor-model]: `packages/domain/src/models/surveyor.ts:1-13`.
[^codes]: `packages/domain/src/codes.ts:12-27`; `packages/domain/src/services/survey-service.ts:42-80,435-446`.
[^anon-auth]: `packages/repository/src/config/firebase-app.ts:36,96-104` (`signInAnonymously`).
[^weather-screen]: `apps/mobile/src/screens/Surveyor/WeatherConditionsScreen.tsx:26` (params), `:30-36` (state), `:40-50` (prefill), `:54-65` (validation), `:67-82` (`goNext`), `:86-98` (save), `:112-145` (fields); `apps/mobile/src/components/Display/WeatherSummary.tsx:7-32`.
[^create-survey]: `apps/mobile/src/screens/Admin/CreateSurvey.tsx:25-34` (params, state), `:42-46` (validation), `:97-117` (save → `SaveAdminCodeScreen`), `:138-151` (fields incl. sunset); `apps/mobile/src/navigation/AdminNavigator.tsx:14-43`.
[^recents]: `apps/mobile/src/services/recentSurveys.ts:6-17` (shape, key `bapp.recentSurveys.v1`, 90-day lifetime), `:65-94`; `apps/mobile/src/screens/WelcomeScreen.tsx:24,34-62,88-97`.
[^functions-missing]: `functions/` contains only `lib/index.js` (+ `.map`), `node_modules`, `package-lock.json`, `ios`; sourcemap lists `src/index.ts`, `src/admin.ts`, `src/generate.ts`; bundle references non-existent `packages/repository/src/mapping/survey-docs.ts`; `firebase/firebase.json:1-14` (no functions block).
[^export-paths]: `apps/mobile/src/services/export/exportSurvey.ts:23-56`; `apps/mobile/src/services/export/shareExport.ts:14-30`; `functions/lib/index.js:44418-44438` (`buildExportOnCompletion`, `buildExportOnRequest`, `deleteExportsOnSurveyDelete`).
[^bct-visits]: BCT Bat Survey Guidelines 4th ed. (Collins 2023) — https://cdn.bats.org.uk/uploads/pdf/Resources/For-professionals/Bat-Survey-Guidelines-4th-edition-AMENDED-27.03.24.pdf (snippets); secondary: https://planninglabs.co.uk/blog/bat-emergence-survey-effort-2023-guidelines
[^report-contents]: https://planninglabs.co.uk/blog/bat-survey-report-reviewers-content-checklist ; example report https://docs.planning.org.uk/20261111/146/TMUC6WGM07Z00/n7vpioksvcfbybzm.pdf ; Tyne Ecology PRA (South Tyneside planning portal).
[^competitors]: Ecobat — https://europepmc.org/article/pmc/5773315 ; FLBWG Bat App protocol — https://www.flbwg.net/uploads/6/2/7/6/6276216/batemergenceappprotocol_v1.2_final.pdf
[^firebase-offline-new-entity]: `packages/domain/src/repositories/*-repository.ts` (ports, `Unsubscribe` at `survey-repository.ts:4`); `packages/repository/src/in-memory/`; `packages/repository/src/locations/firebase-location-repository.ts` (pattern); `packages/repository/src/firebase.ts` (exports).
[^survey-context]: `packages/domain/src/survey-context.ts:1-11`; `packages/repository/src/surveys/firebase-survey-repository.ts:39-42` (`SUBCOLLECTIONS`), `:111-127` (delete cascade), `:140-159` (`getSurveyContext`), `:172-211` (`subscribeSurveyContext`, `loaded.size < 4`).
[^report-model]: `packages/export/src/model/report-model.ts:13-167` (`ReportSurvey` 21-30, `ReportWeather` 33-39, `ReportSurveyor` 41-49, `ReportFigureKind` ~94, `ReportFigure` 106-121); `packages/export/src/model/normalize.ts:29`; `packages/export/src/xlsx/build-xlsx.ts:50-53,126,181-182,215-225`; `packages/export/src/html/build-html.ts:77-78,125-157`.
[^fingerprint]: `functions/lib/index.js:43086-43095` (`surveyContextFingerprint`, "v2:"+hash over survey, locations, surveyors, observations), `:43118-43122` (export constants), `:43294-43328` (retire, prune, delete); the corresponding source (`packages/domain/src/models/survey-export.ts`) is absent from the working tree.
[^oktas]: Met Office, How we measure cloud — https://weather.metoffice.gov.uk/guides/observations/how-we-measure-cloud (via snippet); % → okta conversion is an implementation choice.
[^gridref-practice]: Example 8-figure refs in Tyne Ecology PRA and planning-portal reports (see [^report-contents]); roost-blurring practice unverified.
[^geodesy]: geodesy `osgridref.js` — https://github.com/chrisveness/geodesy/blob/master/osgridref.js (Helmert "accurate to about 4–5 metres").
[^bct-sharing]: BCT data sharing agreement — https://cdn.bats.org.uk/uploads/pdf/Data-Sharing-Agreement-Bat-Reference-Calls-2024.pdf ; NBMP via NBN Atlas — https://cdn.bats.org.uk/uploads/images/Sharing-NBMP-Field-Survey-data-via-the-NBN-Atlas.pdf
[^offline]: `packages/repository/src/config/firestore-mapping.ts:61-77` (`queueWrite`), `:79-116` (`readOwnWrite`), `:139-182` (cache-first reads); `packages/repository/src/surveys/firebase-survey-repository.ts:102-109` (partial update, last write wins); `packages/repository/src/media/firebase-media-repository.ts:123-149,326-366` (pending uploads); `apps/mobile/src/services/firebaseSurveyService.ts:90-94`; no NetInfo or expo-network in `apps/mobile/package.json`; `e2e/features/smoke/patchy-signal.feature`, `slow-connection.feature`.
[^rnmaps]: react-native-maps installation docs — https://raw.githubusercontent.com/react-native-maps/react-native-maps/master/docs/installation.md ; MapView docs (mapType values) — https://raw.githubusercontent.com/react-native-maps/react-native-maps/master/docs/mapview.md
[^rnmaps-expo]: Expo map-view docs — https://docs.expo.dev/versions/latest/sdk/map-view.md ; package.json peer deps — https://raw.githubusercontent.com/react-native-maps/react-native-maps/master/package.json ; Marker docs — https://raw.githubusercontent.com/react-native-maps/react-native-maps/master/docs/marker.md ; issues #5932, #5930 — https://github.com/react-native-maps/react-native-maps/issues/5932 , https://github.com/react-native-maps/react-native-maps/issues/5930 ; iOS SDK policies — https://developers.google.com/maps/documentation/ios-sdk/policies
[^gmaps-libs]: Expo maps docs — https://docs.expo.dev/versions/latest/sdk/maps/ ; RN-maps releases — https://github.com/react-native-maps/react-native-maps/releases ; issues #5646, #5899 — https://github.com/react-native-maps/react-native-maps/issues/5646 , https://github.com/react-native-maps/react-native-maps/issues/5899 ; Mapbox pricing — https://www.mapbox.com/pricing
[^mobile-config]: `apps/mobile/app.json` (static JSON, bundle IDs `com.bapp.mobile`, `expo-build-properties` `useFrameworks: "static"`, no maps key, no location strings); `apps/mobile/ios/BAPP/Info.plist:30,37` (URL schemes; no `LSApplicationQueriesSchemes`, no `NSLocation*`); `apps/mobile/android/app/src/main/AndroidManifest.xml:2-7` (no location permissions).
[^mobile-testing]: `apps/mobile/jest.config.js:10-13` (Firebase mock mapping); `e2e/README.md`; `.github/workflows/ci.yml` (lint, typecheck, unit, integration, domain, repository, export; no e2e).
[^places]: Place Autocomplete (New) — https://developers.google.com/maps/documentation/places/web-service/place-autocomplete ; session tokens — https://developers.google.com/maps/documentation/places/web-service/legacy/session-tokens
[^gmaps-appcheck]: Places SDK App Check — https://developers.google.com/maps/documentation/places/android-sdk/app-check ; Static Maps usage and billing — https://developers.google.com/maps/documentation/maps-static/usage-and-billing
[^gmp-pricing]: Google Maps Platform pricing — https://developers.google.com/maps/billing-and-pricing/pricing ; https://mapsplatform.google.com/pricing/
[^os-plans]: OS Data Hub plans — https://datahub-prd.omse.os.uk/plans ; API terms (caching ≤24 h for premium) — https://osdatahub.os.uk/legal/apiTermsConditions (via snippet); https://apis.io/plans/ordnance-survey/ordnance-survey-plans/
[^maps-urls]: Google Maps URLs — https://developers.google.com/maps/documentation/urls/get-started ; iOS URL scheme — https://developers.google.com/maps/documentation/urls/ios-urlscheme
[^apple-urls]: Apple unified Map URLs — https://developer.apple.com/documentation/mapkit/unified-map-urls ; legacy Map Links (archived) — https://developer.apple.com/library/archive/featuredarticles/iPhoneURLScheme_Reference/MapLinks/MapLinks.html ; Android Maps intents — https://developer.android.com/guide/components/google-maps-intents
[^flightpath-code]: `apps/mobile/src/components/Interactive/FlightPathCanvas.tsx` (`Gesture.Pan`, `displayToImagePoint`, rotation handling); `apps/mobile/src/components/BottomSheets/AddFlightPathBottomSheet.tsx`; `apps/mobile/src/screens/Surveyor/AddObservationScreen.tsx:~90-108,~163`; `apps/mobile/src/screens/Surveyor/SurveySummaryScreen.tsx:124-125`; `packages/repository/src/observations/firebase-observation-repository.ts:52`; `packages/export/src/html/runtime.ts:29-42,158-159,305-345`; `docs/DESIGN-boundary-media-and-flight-paths.md:8-19,52-80,440-466`.
[^turf]: Turf area — https://raw.githubusercontent.com/Turfjs/turf/master/packages/turf-area/README.md ; centroid — https://raw.githubusercontent.com/Turfjs/turf/master/packages/turf-centroid/README.md
[^gmp-offline]: Google SDK caching/prefetch restrictions (see [^gmp-terms]); vector-only fallback is a design recommendation.
[^expo-location]: Expo Location docs — https://docs.expo.dev/versions/latest/sdk/location.md ; Android location permissions — https://developer.android.com/develop/sensors-and-location/location/permissions ; A-GNSS — https://en.wikipedia.org/wiki/Assisted_GNSS
[^esri]: Esri static maps in reports — https://doc.esri.com/en/arcgis-online/latest/reference/static-maps.html
[^inspire]: HMLR INSPIRE dataset — https://use-land-property-data.service.gov.uk/datasets/inspire (403 when fetched); OGL summary — https://rarecontext.com/sources/hmlr-inspire-polygons ; indicative boundaries — https://platbookmapper.com/posts/inspire-index-polygons-explained.html
[^hmlr-fees]: https://www.staging.publishing.service.gov.uk/guidance/hm-land-registry-information-services-fees ; https://landcheck.uk/guides/land-registry-title-deeds-copy
[^planning-data]: Planning Data planning-application dataset — https://www.planning.data.gov.uk/dataset/planning-application
[^licences]: `LICENSE:1-3` (GNU GPL v3); `privacy-policy.html/privacy-policy.html:170` ("© 2026 BAPP. All rights reserved"); no NOTICE or attribution file in the repo.
[^weather-rules]: `packages/domain/src/field-rules.ts:51-57` (`WEATHER_RULES`), `:59` (`START_RAIN_OPTIONS`), `:64-86` (`validateRain`, `validateWeather`).
[^openmeteo]: Open-Meteo forecast docs — https://open-meteo.com/en/docs ; UKMO models (`ukmo_seamless`, CC BY-SA note) — https://open-meteo.com/en/docs/ukmo-api ; historical forecast — https://open-meteo.com/en/docs/historical-forecast-api ; licence — https://open-meteo.com/en/licence
[^openmeteo-pricing]: https://open-meteo.com/en/pricing ; https://open-meteo.com/en/terms ; Standard ~$29 per month from third party https://apio.sh/apis/open-meteo (unconfirmed).
[^metoffice]: Met Office DataHub site-specific overview — https://datahub.metoffice.gov.uk/docs/f/category/site-specific/overview ; pricing — https://datahub.metoffice.gov.uk/pricing/site-specific ; licence quote via https://signal-lab.qdt.ai/datasets/met-office-weather-datahub ; field naming notes https://docs.rs/rjw-metoffice/latest/rjw_metoffice/index.html
[^owm]: OpenWeather One Call — https://openweathermap.org/api/one-call-3
[^weatherkit]: WeatherKit — https://developer.apple.com/weatherkit/ ; attribution — https://developer.apple.com/weatherkit/data-source-attribution/ ; CurrentWeather — https://developer.apple.com/documentation/weatherkitrestapi/currentweather/currentweatherdata (snippet)
[^weather-providers]: OpenWeather pricing — https://openweathermap.org/price ; Google Weather policies — https://developers.google.com/maps/documentation/weather/policies ; Google Weather reference — https://developers.google.com/maps/documentation/weather/quick-reference ; Tomorrow.io and Visual Crossing tiers — https://apiscout.dev/guides/best-weather-climate-apis-2026
[^beaufort]: Met Office Beaufort scale — https://weather.metoffice.gov.uk/guides/coast-and-sea/beaufort-scale (m/s lower bounds derived from knots).
[^netinfo]: Expo NetInfo — https://docs.expo.dev/versions/latest/sdk/netinfo.md ; expo-network — https://docs.expo.dev/versions/latest/sdk/network.md
[^bct-weather]: BCT guidelines para 2.4.1 (via snippet); thresholds from https://planninglabs.co.uk/blog/bat-emergence-survey-effort-2023-guidelines (secondary).
[^suncalc]: suncalc README — https://raw.githubusercontent.com/mourner/suncalc/master/README.md
[^firebase-sdk]: `apps/mobile/package.json:39-44` (`@react-native-firebase/*` ^22.4.0); `packages/repository/package.json:26-29`.
[^appcheck]: `apps/mobile/src/services/appCheck.ts:33-75`; `patches/@react-native-firebase__app-check@22.4.0.patch`.
[^retention]: `packages/repository/src/FIREBASE_ARCHITECTURE.md:325-339` (expiresAt TTL design, 30 days), `:132`; `firebase/README.md:58-65,76-82` (GDPR Storage sweep does not exist).
[^v2-rules]: `packages/repository/src/FIREBASE_ARCHITECTURE.md:161-171` (what anonymous auth does not protect), `:~240-320` (v2 member/admin model; line 293 weather update rule).
[^firebase-readme]: `firebase/README.md:6-16` (real project `bapp-ca44b`; open rules warning), `:58-65` (location media not survey-scoped), `:99-103`.
[^legal]: Subagent legal synthesis; Mayer Brown on recognised legitimate interest — https://www.mayerbrown.com/en/insights/publications/2026/07/ico-issues-guidance-on-recognized-legitimate-interest ; ICO DUAA schedules — https://cy.ico.org.uk/about-the-ico/what-we-do/legislation-we-cover/data-use-and-access-act-2025/the-data-use-and-access-act-2025-duaa-summary-of-the-changes/schedules/ (items marked uncited in the research are background knowledge).
[^ico-dpia]: ICO, When do we need to do a DPIA? — https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/data-protection-impact-assessments-dpias/when-do-we-need-to-do-a-dpia/ ; examples of high-risk processing — https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/data-protection-impact-assessments-dpias/examples-of-processing-likely-to-result-in-high-risk/
[^exif]: `apps/mobile/src/screens/Surveyor/CapturePhotoScreen.tsx:73-79,98-102`; `apps/mobile/src/components/Interactive/DocumentUpload.tsx:47-52` (`quality: 0.8`, no EXIF handling; grep found no EXIF stripping code).
[^firebase-dpa]: Secondary summary of the Firebase DPA — https://gdprstack.com/vendors/firebase (verify against firebase.google.com/terms/data-processing-terms).
[^dpf]: https://www.dataprivacyframework.gov/participant/5780.Google ; UK Data Bridge summary — https://eucsoft.com/en/uk-transfers/
[^maps-controller]: Google Maps Controller-Controller Data Protection Terms — https://cloud.google.com/maps-platform/terms/maps-controller-terms/index-20180501 ; current — http://business.safety.google/controllerterms/
[^play-location]: Google Play foreground location — https://support.google.com/googleplay/android-developer/answer/17033915 ; background location — https://support.google.com/googleplay/android-developer/answer/9799150
[^play-datasafety]: https://developer.android.com/privacy-and-security/declare-data-use ; https://support.google.com/googleplay/android-developer/answer/10787469
[^apple-privacy]: Apple privacy manifest — https://developer.apple.com/documentation/bundleresources/privacy-manifest-files ; Expo Apple privacy guide — https://docs.expo.dev/guides/apple-privacy.md
[^caa]: CAA drone code — https://www.caa.co.uk/drones/open-category/drone-code/getting-what-you-need-to-fly-legally/
[^export-tests]: `packages/export/src/**/__tests__` (normalize, build-xlsx, build-html, assemble/integration); `apps/mobile/tests/unit/services/export/*`; `e2e/features/journeys/export/export.feature`; no Cloud Function or rules tests exist.
