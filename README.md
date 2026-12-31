# BAPP — Bat Survey App

BAPP is a mobile application for completing ecological bat surveys. It supports two user journeys: **survey admins** who create and configure surveys, and **surveyors** who record bat observations in the field.

## Business Context

Ecological bat surveys require multiple surveyors positioned at different locations around a site, each recording bat activity during a defined time window around sunset. The survey admin defines the site, locations, and timing; surveyors record species, sighting/hearing counts, timestamps, and flight paths. Once all surveyors are done, the admin exports the results (a spreadsheet, an interactive flight-path report and the photos) for submission to the local council.

### Survey Admin Journey

1. Create a survey: define site name, postcode, date, and start, sunset/sunrise and end times. Optionally mark the exact site on a map, which suggests its postcode (see [Site pin](#site-pin)). Choosing a dusk or dawn survey fills the times in from the site and date (see [Survey times](#survey-times)); each can then be edited
2. Upload a boundary image (map with site perimeter marked)
3. Define survey locations on the boundary image
4. Share a **surveyor code** with the team (surveyors use this to join)
5. Retain an **admin code** to return to the survey admin view
6. After all surveyors are done, mark the survey as complete and export the results: a zip with `survey-data.xlsx`, `flight-paths.html` and the survey photos

### Surveyor Journey

1. Enter the surveyor code to join a survey
2. Declare their name and select which surveyor they are (allows picking up where they left off)
3. Claim a location (admin suggests locations; surveyors confirm or adjust on arrival)
4. Take a front-view photo and equipment setup photo at their location
5. Record bat observations: species, first/last seen times, seen count, heard count
6. Draw flight paths as vector annotations on the front-view photo
7. The lead surveyor records weather on behalf of the team
8. Mark themselves as done when finished (can continue recording after the scheduled end time if needed)

### Access Model (v1)

The initial release uses code-based access instead of user accounts. Each survey generates two codes:

- **Admin code** — gives the creator access to the admin view
- **Surveyor code** — shared with the team to access the surveyor view

The next phase keeps this model and adds server-checked codes, per-survey membership and a fixed retention period after which surveys are deleted. User accounts are an aspirational later step, not a requirement. See [Firebase Architecture](packages/repository/src/FIREBASE_ARCHITECTURE.md) for the data protection position and the membership model.

## Architecture

BAPP uses a **ports-and-adapters** (hexagonal) architecture with three layers:

```
┌─────────────────────────────────────────────┐
│  Frontend (apps/mobile)                     │
│  React Native (Expo) — could add web later  │
└──────────────────┬──────────────────────────┘
                   │
┌──────────────────▼──────────────────────────┐
│  Domain (packages/domain)                   │
│  Pure TypeScript — models, interfaces,      │
│  validation, business logic                 │
└──────────────────┬──────────────────────────┘
                   │
┌──────────────────▼──────────────────────────┐
│  Repository (packages/repository)           │
│  Firebase — could swap backend later        │
└─────────────────────────────────────────────┘
```

- **Domain** — defines models, repository interfaces, and business logic in pure TypeScript with no framework dependencies. This is the source of truth for what the app can do.
- **Repository** — implements the domain's repository interfaces using Firebase (Firestore, Auth, Storage). Handles persistence, real-time sync, offline caching, and media uploads. Swappable without changing the domain or frontend.
- **Frontend** — React Native mobile app via Expo. Consumes the domain layer for business logic and the repository layer for data access. Additional frontends (e.g. a web app) can be added as separate packages.

### Data Model

| Entity | Description | Key relationships |
|---|---|---|
| **Survey** | Top-level container with site details, timing, codes, weather, status, and the `boundary` media asset | Has many Locations, Surveyors |
| **Location** | A physical survey point on the site, with position on the boundary image | Belongs to Survey, optionally assigned to a Surveyor. Has front-view and equipment photos (each a media asset). Has many Observations |
| **Surveyor** | A participant in a survey (not a persistent user account in v1) | Belongs to Survey, optionally assigned to a Location |
| **Observation** | A single bat record: species, counts, timestamps, flight paths | Belongs to Survey, Location, and Surveyor |

#### Media assets

Every image (the survey's `boundary`, and each location's `frontViewImage` /
`equipmentImage`) is a **`MediaAsset`**, not a bare reference string. A source
image may be a PDF (boundary maps are often downloaded, not photographed) or a
HEIC photo (iOS), so "the file we stored" and "the image we display" are not the
same object. `MediaAsset` makes the upload→display pipeline explicit:

- `sourceRef` — the bytes that were uploaded (may be a PDF/HEIC)
- `renderRef` — the displayable raster (PNG/JPEG); `null` until produced
- `status` — `uploading` | `processing` | `ready` | `failed`

The design is for the repository adapter to normalize any source into a
renderable raster (rasterizing PDFs, transcoding HEIC), so the domain and
frontend stay format-agnostic. When rasterization is asynchronous (e.g. a
server-side Cloud Function), a `MediaAsset` is `processing` with
`renderRef: null`, and the status flips to `ready` via the survey/location
subscription. **No rasterizer is implemented yet**, so a PDF or HEIC source
currently stays `processing` (see `firebase/README.md`).

`status` is a **global / other-devices** signal: `processing` means "the shared
render isn't ready for devices that don't already hold the bytes." The device
that just picked the image draws on it **immediately and offline** — it must not
wait on upload or rasterization. (This offline-first requirement is why PDF
rasterization may need to run client-side rather than server-only; see the
architecture note.) See
`packages/repository/src/FIREBASE_ARCHITECTURE.md` and
`docs/DESIGN-boundary-media-and-flight-paths.md`.

#### Flight paths and surfaces

An `Observation`'s `flightPaths` may be drawn on **two** images: the birds-eye
view (the survey boundary) and the as-seen view (the location's front-view
photo). Each `FlightPath` therefore carries a `surface: 'boundary' | 'frontView'`
tag identifying which image's normalized coordinate space its points live in.

### Site pin

**Mark the exact site on a map** on the survey details form opens a full-screen map (`expo-maps`: Apple Maps on iOS, Google Maps on Android). The admin moves the map under a fixed pin, and its position is saved as `sitePin` (`{ latitude, longitude }`, or `null`). It is optional, and the app never asks for the phone's location.

The map opens on the postcode already entered, or on the UK if there isn't one. Once the pin is placed, the nearest postcode fills an empty postcode field, or is offered beside one already typed. Postcodes are looked up with [postcodes.io](https://postcodes.io), which is free and needs no key. It is sent the postcode or the pin's position and nothing else about the survey. Without a connection, or in Northern Ireland (whose postcode data needs a paid licence), nothing is suggested and the rest of the form still works.

### Survey times

Choosing **Dusk** or **Dawn** on the survey details form fills in three times, calculated on the device with [`suncalc`](https://github.com/mourner/suncalc), so it works offline:

| Type | Start | End |
|---|---|---|
| Dusk | 15 minutes before sunset | 1.5 hours after sunset |
| Dawn | 1.5 hours before sunrise | 15 minutes after sunrise |

With a [site pin](#site-pin), the times are for that exact position. Without one, they are for the centre of the postcode's first half (e.g. `SW1A`), so are approximate: usually within a minute, but several minutes out in the largest rural areas. That doesn't cover Northern Ireland, the Channel Islands or the Isle of Man, so times there need a pin or are entered by hand. The dusk/dawn choice isn't stored; when a survey is edited, it is worked out from the saved time (before noon is dawn).

`apps/mobile/src/data/outcodes.json` is generated from [OS Code-Point Open](https://www.ordnancesurvey.co.uk/products/code-point-open). To refresh it, download the CSV zip and run:

```bash
node apps/mobile/scripts/generate-outcodes.mjs path/to/codepo_gb.zip
```

The data is used under the [Open Government Licence](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/), which requires this credit in the app and here. Update the years in both places (`POSTCODE_DATA_CREDIT` in `CreateSurvey.tsx`) when refreshing:

> Contains Ordnance Survey data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and database right 2026. Contains National Statistics data © Crown copyright and database right 2026.

### Design Principles

- **Nullable by default** — most fields are optional. The app handles missing data gracefully; the admin can always fill gaps in the exported spreadsheet after the fact.
- **Semi-structured** — each entity has a typed core for fields that drive business logic or special handling, plus a `data: Record<string, unknown>` bag for extensible fields that the frontend can use freely.
- **Granular updates** — entities are independently writable with field-level partial patches. This minimises conflicts when multiple surveyors sync simultaneously, especially in areas with poor signal.
- **Real-time subscriptions** — repository interfaces support both one-shot queries and callback-based subscriptions for live UI updates (maps to Firestore's `onSnapshot`).
- **Offline-first** — the repository layer (Firebase SDK) handles local caching, retry on connectivity loss, and conflict resolution. The domain layer is unaware of network state.

### API Conventions

**All writes go through `SurveyService`.** The frontend must not call repository write methods (`create`, `update`, `delete`) directly. The service is the single point for validation and business logic. This is enforced by convention, not by the type system — please respect it.

**Reads currently go through the `SurveyService` façade.** Although repositories expose read methods (`findById`, `findBySurveyId`, `subscribe*`) that are safe to call directly, the mobile app routes *all* reads through the service (it only ever receives a `surveyId` and re-reads on demand). A single read surface keeps offline caching and real-time subscriptions in one place. Prefer:

- `subscribeSurveyContext(surveyId, cb)` — the live view of a survey and all its child entities, backed by Firestore `onSnapshot` and the offline cache. Screens get it through `ActiveSurveyProvider` / `useActiveSurvey()`, which also prefetches the survey's media.
- `getSurvey(surveyId)` — a single survey document (use this when you only need the survey, e.g. to read `boundary`).
- `getSurveyContext(surveyId)` — a one-shot snapshot of a survey and all its child entities.

**Partial updates with null semantics.** Update inputs use `Partial<>` with explicit `null` support:
- Omitting a field = don't touch it
- Setting a field to a value = update it
- Setting a field to `null` = clear it

**Best-effort validation.** The service validates against the current local state before every write. Because the device may be offline, this is best-effort — the local state may be stale. Once a write is accepted locally, the repository layer syncs it to the cloud without re-validation. This means:
- Obvious mistakes (negative counts, invalid timestamps) are caught immediately
- Cross-device conflicts (two surveyors claiming the same location while offline) are accepted and surfaced as warnings for the admin to resolve
- Data is never silently rejected after the user thinks it was saved

**Pluggable validation.** Business rules are defined by implementing the `SurveyValidator` interface, which receives a `SurveyContext` (the full survey state) and a `SurveyChange` (which entity was modified) and throws `ValidationError` if invalid. The service calls the validator before every write. The validator is a required `SurveyService` constructor argument: the app passes `FieldValidator` (`packages/domain/src/field-validator.ts`), and `NoOpValidator` is available for tests. To add rules, implement `SurveyValidator` and pass it in — no changes to data flow code required.

**Validation rules must only fail newly introduced bad state.** Because multiple devices may sync concurrently, the survey context may already contain inconsistencies (e.g. an observation referencing a deleted location due to an offline sync conflict). Validation rules must scope their checks to the entity identified by `SurveyChange` and its direct relationships — never fail the entire context. If a rule rejects pre-existing bad state, it blocks all further writes and puts the data into an unrecoverable state. Use the `change` parameter to identify what was modified and only validate that.

## Monorepo Structure

```
BAPP/
├── apps/
│   └── mobile/          # React Native (Expo) app
├── packages/
│   ├── domain/          # Models, repository interfaces, services
│   ├── repository/      # In-memory + Firebase repository implementations
│   └── export/          # Survey export (XLSX / HTML)
├── docs/                # Feature design docs
├── e2e/                 # Appium + Cucumber end-to-end tests (see e2e/README.md)
├── firebase/            # Firestore/Storage rules, indexes, emulator config (see firebase/README.md)
├── patches/             # pnpm patches for third-party packages
├── .husky/              # Pre-commit hook: lint-staged, typecheck, mobile unit tests
├── package.json         # pnpm workspace root
└── pnpm-workspace.yaml
```

## Development

### 1. Install tools

| Tool | Version | Needed for |
| --- | --- | --- |
| [Node.js](https://nodejs.org/) | 22.13+ or 24 (CI uses 22) | Everything. Avoid 25+: Expo SDK 58 doesn't support 25, and the e2e WebdriverIO client fails on 26 (`UND_ERR_INVALID_ARG`) |
| pnpm (via Corepack) | 9.15.9 (pinned by `packageManager`) | Everything: `corepack enable pnpm` |
| Xcode + Command Line Tools + an iOS Simulator runtime | Xcode 26.6 or 27 | iOS builds (macOS only). App Store uploads need the iOS 27 SDK (Xcode 27) from April 2027. Xcode 27 needs macOS 26.6+ to open (its command-line tools work on older macOS; see `IOS_HEADLESS` in e2e/README.md) |
| [CocoaPods](https://cocoapods.org/) | latest | iOS builds: `brew install cocoapods` |
| Android Studio (SDK, platform tools, an AVD) + JDK 17 | latest | Android builds; set `ANDROID_HOME` and put `adb` on your `PATH` |
| [Firebase CLI](https://firebase.google.com/docs/cli) + JDK 21 | latest | The local Firebase Emulator Suite, which the e2e tests run against. Requires Java 11+; Firestore will soon require 21. `npm i -g firebase-tools` |
| [Toxiproxy](https://github.com/Shopify/toxiproxy) | latest | The e2e tests, which use it to simulate lost signal and a slow connection between the app and the emulators: `brew install toxiproxy` |
| EAS CLI | repo dev dependency | Cloud builds: `pnpm --filter @bapp/mobile exec eas …` (no global install needed) |

You don't need Expo Go. BAPP uses native modules (React Native Firebase), so it
runs in a **dev client** that you build locally or with EAS.

### 2. Install and build

```bash
corepack enable pnpm
pnpm install          # also applies patches/ (see "Patched dependencies" below)
pnpm build            # build @bapp/domain + @bapp/repository
pnpm typecheck        # typecheck all packages
pnpm lint
```

### 3. Run the mobile app

```bash
cd apps/mobile
npx expo prebuild     # generate ios/ + android/ (gitignored, regenerated from app.json + plugins/)
pnpm ios              # build + install the dev client on a simulator, start Metro
pnpm android          # same for Android
pnpm start            # Metro only, once a dev client is already installed
```

Re-run `npx expo prebuild` and rebuild the dev client (`pnpm ios` / `pnpm android`) whenever:
- a native dependency is added or upgraded,
- `app.json`, `app.config.js` or anything in `apps/mobile/plugins/` changes, or
- a file in `patches/` changes.

JS-only changes just need Metro. Never hand-edit `ios/` or `android/`; change
`app.json` or a config plugin instead. A stale `android/` fails at runtime rather
than at build time: one generated before Crashlytics was added builds fine but
crashes on launch with "The Crashlytics build ID is missing".

`build:e2e:android` re-runs prebuild in e2e mode, which lets `android/` send
plain HTTP to the emulator hosts (see [e2e/README.md](e2e/README.md#building-the-app-binary)).
Run `npx expo prebuild --platform android` again before a normal Android build
to remove that.

**Google Maps key (Android only).** The site map needs a key with the Maps SDK
for Android enabled, restricted to the package `com.bapp.mobile` and its signing
certificates. Set `GOOGLE_MAPS_ANDROID_API_KEY` before `npx expo prebuild`, and
as an EAS environment variable for EAS builds; never commit it. Without it the
app runs, but the map is blank and a pin can't be placed. Apple Maps needs no key.

### 4. Choose a backend

The app picks its backend at startup from two env vars (see
`apps/mobile/src/services/firebaseSurveyService.ts`). Set them inline or in
`apps/mobile/.env.local`, which is gitignored and per-developer:

| `EXPO_PUBLIC_USE_FIREBASE` | `EXPO_PUBLIC_FIREBASE_EMULATOR` | Backend |
| --- | --- | --- |
| unset (default) | — | **In-memory.** Starts empty, lost on restart, no network |
| `true` | `true` | **Local Firebase Emulator Suite** (Firestore :8080, Auth :9099, Storage :9199) |
| `true` | unset | **Real Firebase project `bapp-ca44b`** |

```bash
# In-memory (default)
pnpm ios

# Local emulators: start them first (one-time: create firebase/.firebaserc,
# see firebase/README.md)
(cd ../../firebase && firebase emulators:start)
EXPO_PUBLIC_USE_FIREBASE=true EXPO_PUBLIC_FIREBASE_EMULATOR=true pnpm ios
# On the Android emulator, also set EXPO_PUBLIC_FIREBASE_EMULATOR_HOST=10.0.2.2

# Real project
EXPO_PUBLIC_USE_FIREBASE=true pnpm ios
```

> ⚠️ **There is currently only one real Firebase project, and production uses
> it.** The committed `GoogleService-Info.plist` and `google-services.json` point
> at `bapp-ca44b`, and the `development`, `preview` and `production` EAS profiles
> (`apps/mobile/eas.json`) all set `EXPO_PUBLIC_USE_FIREBASE=true` without the
> emulator flag. Running locally against "real" Firebase therefore reads and
> writes **production data**, under open v1 rules. Prefer the in-memory backend
> or the emulators for day-to-day work, and clean up any test data you create.

`EXPO_PUBLIC_*` values are compiled into the JS bundle at build time. After
changing one, restart Metro with `pnpm start --clear`. Release builds don't
take `--clear`, and Metro's cache doesn't notice env-only changes, so clear
`"$TMPDIR/metro-cache"` before a Release build that switches backend (the
`build:e2e:*` scripts do this). Expo also reads `.env.local` at build time.

Firebase Auth keeps its anonymous user in the iOS keychain, which survives
reinstalls. After switching between the real project and the emulators, that
user can't refresh its token, so Firestore requests fail. Reset the
simulator's keychain with `xcrun simctl keychain booted reset`.

### Firebase App Check (one-time, per developer)

Firebase App Check verifies that backend requests come from the genuine app:
release builds use Play Integrity on Android and App Attest/DeviceCheck on iOS.
Simulators, emulators and dev builds can't pass those checks, so dev builds use
the **debug provider**, which requires each developer to register their own
debug token. Use one token per developer, so a single token can be revoked
without affecting anyone else, and treat it like a password: anyone holding
it can pass App Check as the app.

1. Generate a token and add it to `apps/mobile/.env.local` (gitignored):

   ```bash
   cd apps/mobile
   echo "EXPO_PUBLIC_APP_CHECK_DEBUG_TOKEN=$(uuidgen)" >> .env.local
   ```

2. In the Firebase Console, open **App Check > Apps**. For **both** the iOS and
   the Android app, open the ⋮ menu, choose **Manage debug tokens > Add debug
   token**, and paste the same value under a name that identifies you
   (e.g. "Kerry – MacBook").

3. App Check is a native module, so if your dev client was built before it was
   added, rebuild it:

   ```bash
   cd apps/mobile
   npx expo prebuild
   EXPO_PUBLIC_USE_FIREBASE=true pnpm ios        # or: pnpm android
   ```

   Restart Metro with `--clear` after changing `.env.local`. `EXPO_PUBLIC_*`
   values are compiled into the JS bundle.

#### Confirming your debug token works

App Check only runs when the Firebase backend is enabled
(`EXPO_PUBLIC_USE_FIREBASE=true`). It is skipped when
`EXPO_PUBLIC_FIREBASE_EMULATOR=true`, because the Emulator Suite doesn't verify App Check.
On startup, dev builds request a token and log the result to the Metro
terminal:

| Log line | Meaning |
| --- | --- |
| `[appCheck] token check OK — Firebase accepted the debug token` | ✅ Working. |
| `[appCheck] token check FAILED (is the debug token registered?)` | Token missing from the console or mistyped, or `.env.local` wasn't picked up (restart Metro with `--clear`). The error printed after it shows the reason. |
| `[appCheck] native module missing; rebuild the dev client…` | Your installed dev client predates App Check; rebuild it (step 3). |
| No `[appCheck]` lines | Firebase isn't enabled, or emulator mode is on. |

You can also check **Firebase Console > App Check > APIs**: after a few
minutes, requests from your build appear as *verified*. Release builds ignore
`EXPO_PUBLIC_APP_CHECK_DEBUG_TOKEN` and always use real attestation.

## Testing

### Test suites and the backend each one uses

No automated suite touches a real Firebase project. The e2e suite runs against
the local Firebase Emulator Suite. Everything else uses in-memory repositories
or mocks. The Firebase adapters (`packages/repository/src/{surveys,locations,surveyors,observations,media}/firebase-*.ts`,
which wrap the React Native Firebase SDK) are unit-tested in the repository
Vitest suite with the SDK mocked. Only the e2e suite exercises them against
real Firebase behaviour (the emulators).

| Suite | Command (from repo root) | Runner | Backend | In CI? |
| --- | --- | --- | --- | --- |
| Lint | `pnpm lint` | ESLint | — | ✅ |
| Typecheck | `pnpm build && pnpm typecheck` | tsc | — | ✅ |
| Domain | `pnpm --filter @bapp/domain test` | Vitest | None (pure logic) | ✅ |
| Repository | `pnpm --filter @bapp/repository test` | Vitest | In-memory repos; Firebase SDK mocked with `vi.mock` | ✅ |
| Export | `pnpm --filter @bapp/export test` | Vitest | None (pure logic) | ✅ |
| Export report | `pnpm --filter @bapp/export test:browser` | Vitest + Playwright | None (a made-up survey) | ✅ |
| Mobile unit | `pnpm --filter @bapp/mobile test:unit:coverage` | Jest | In-memory; `@react-native-firebase/*` mapped to `apps/mobile/tests/jest/firebaseMock.ts`. Enforces **90%** global coverage | ✅ |
| Mobile integration | `pnpm --filter @bapp/mobile test:integration` | Jest | In-memory + Firebase mock | ✅ |
| End-to-end | `pnpm --filter @bapp/e2e test:ios` / `test:android` | WebdriverIO + Appium + Cucumber | **Firebase Emulator Suite** (Auth, Firestore, Storage; started by the runner), on a Release build in a simulator or emulator | ❌ Local only; see [`e2e/README.md`](e2e/README.md). Smoke tests cover creating, joining (from a different phone) and checking the status of a survey, including with lost signal and high latency. Journeys (`--suite <name>`) cover media upload, observations, flight paths, admin edits, report export and resuming a survey. Passing on iOS and Android |

To run everything CI runs:

```bash
pnpm install && pnpm lint && pnpm build && pnpm typecheck
pnpm --filter @bapp/domain test
pnpm --filter @bapp/repository test
pnpm --filter @bapp/export test
pnpm --filter @bapp/mobile test:unit:coverage
pnpm --filter @bapp/mobile test:integration
```

CI (`.github/workflows/ci.yml`) runs each of these as a separate job on Node 22
for every pull request to `main`.

### Report rendering checks

These open a made-up survey's HTML report and check from screenshots that every
flight path is drawn. Install the browsers once, then run the desktop checks
(Chromium and WebKit, at phone and desktop sizes, with scripts on and off, and in
print colours):

```sh
pnpm --filter @bapp/export exec playwright install --only-shell chromium webkit
pnpm --filter @bapp/export test:browser
```

To check phones, start an Android emulator or iOS simulator (or plug in an Android
phone with USB debugging), then run:

```sh
pnpm --filter @bapp/export test:devices
# Only one device, by `adb devices` serial or simulator UDID:
REPORT_DEVICE=emulator-5554 pnpm --filter @bapp/export test:devices
```

It checks Android's built-in HTML viewer, Chrome on Android and Safari on iOS, on
every running device, and saves screenshots to `packages/export/device-screenshots/`.
Include an Android 11 (API 30) emulator without Google Play: its old WebView is where
flight paths once went missing. iOS Quick Look and the viewers in Gmail, Drive and
Samsung's My Files can't be automated here; check those by hand on a phone.

### End-to-end tests

The e2e build uses the **Firebase Emulator Suite**, so scenarios go through
the real Firebase adapters and Firestore rules without touching `bapp-ca44b`.
The app reaches the emulators through [Toxiproxy](https://github.com/Shopify/toxiproxy),
so scenarios can drop the signal or add latency. Scenarios also switch to a
"different phone" (the app relaunched with its data cleared) so that surveys
are fetched from Firebase rather than the device's cache. The runner starts
the emulators and Toxiproxy (or reuses ones already running), clears Firestore,
the app's data and the simulator keychain before each scenario, and stops what
it started afterwards. You need the Firebase CLI, a JDK and Toxiproxy installed
(see "Tools"). The short version (full setup is in
[`e2e/README.md`](e2e/README.md)):

```bash
# Appium drivers are registered by `pnpm install`; don't run `appium driver install`.
pnpm --filter @bapp/mobile build:e2e:ios   # Release build wired to the emulators
IOS_APP_PATH=$PWD/apps/mobile/.e2e-build/ios-derived-data/Build/Products/Release-iphonesimulator/BAPP.app \
IOS_DEVICE="iPhone 17 Pro" IOS_VERSION=26.4 \
  pnpm --filter @bapp/e2e test:ios

# Android: boot an AVD first
pnpm --filter @bapp/mobile build:e2e:android
ANDROID_APP_PATH=$PWD/apps/mobile/android/app/build/outputs/apk/release/app-release.apk \
ANDROID_DEVICE=emulator-5554 pnpm --filter @bapp/e2e test:android
```

Always build with `build:e2e:ios` (or `build:e2e:android`) rather than a plain
`expo run:ios`. It sets the emulator env vars (pointing the app at the
Toxiproxy ports) and clears the Metro cache, without which you can get an
in-memory binary. The create-survey scenario
checks that the survey reached the Firestore emulator, so a wrongly built
binary fails fast.

By default the runner uses a dedicated "BAPP e2e" simulator, which it creates
on the first run and reuses after that. Set `IOS_DEVICE`/`IOS_VERSION` to use
another simulator you have installed (`xcrun simctl list devices available`).
The runner wipes the keychains of the simulator it uses. The Release build
embeds the JS bundle, so rebuild after changing app code (each run reinstalls
it). The full suite takes about 25 minutes on iOS and 18 on Android.

If Appium fails at startup with
`The requested module 'minimatch' does not provide an export named 'Minimatch'`,
your `e2e/node_modules` was left in an old layout by an earlier install.
Delete it and reinstall: `rm -rf e2e/node_modules && pnpm install`.

### Future direction

Today the e2e suite runs against the Firebase Emulator Suite, every other
automated suite runs against in-memory repositories or mocks, and the only real
Firebase project (`bapp-ca44b`) is production. Over time we intend to:

- move more suites (likely repository and integration tests of the Firebase
  adapters) onto the **Firebase Emulator Suite**, so that Firestore/Storage
  rules and adapter behaviour are tested more directly;
- create a **separate development Firebase project** for any test that needs
  a real backend, so tests and local runs never touch production data;
- run more of this (emulator-backed tests, and possibly e2e) in CI.

Until then, keep tests on in-memory or the emulators, and treat
`EXPO_PUBLIC_USE_FIREBASE=true` without the emulator as "touching production".
