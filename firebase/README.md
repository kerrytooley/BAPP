# Firebase config

Version-controlled config for the emulator suite **and** for a real cloud
project.

> ### ⚠️ The committed native config targets a REAL cloud project
> The committed `apps/mobile/google-services.json` and
> `apps/mobile/GoogleService-Info.plist` are for the **real** Firebase project
> **`bapp-ca44b`** (bucket `bapp-ca44b.firebasestorage.app`) — they are **not**
> `demo-` placeholders. All three EAS build profiles (`development`, `preview`,
> `production`) set `EXPO_PUBLIC_USE_FIREBASE=true` and **none** set
> `EXPO_PUBLIC_FIREBASE_EMULATOR`, so a build from any of them talks to the
> **real cloud backend** — governed by the loose v1 rules below (any anonymous
> caller can read/write everything). To develop against the emulator instead,
> you **must** opt in explicitly with `EXPO_PUBLIC_FIREBASE_EMULATOR=true` (see
> step 5); it is not the default.

This directory pairs with the `@react-native-firebase` repository adapters in
`packages/repository/src/**/firebase-*.ts` (exported via
`@bapp/repository/firebase`). See `packages/repository/src/FIREBASE_ARCHITECTURE.md`
for the design.

## Start the emulators

> **Note:** `.firebaserc` is gitignored (repo `.gitignore`), so it is **not**
> committed. Create `firebase/.firebaserc` locally first. A `demo-` project id
> keeps the emulator fully offline with no real credentials/billing:
> ```json
> { "projects": { "default": "demo-bapp" } }
> ```
> The emulator connection is chosen at runtime by `EXPO_PUBLIC_FIREBASE_EMULATOR`
> (step 5), independent of the real project id baked into the committed native
> files — that id only namespaces local emulator data.

```bash
npm i -g firebase-tools      # or: npx firebase-tools
cd firebase
firebase emulators:start     # Firestore :8080, Auth :9099, Storage :9199, UI on
```

Ports are in `firebase.json` and mirrored by `DEFAULT_EMULATOR_CONFIG` in
`packages/repository/src/config/firebase-app.ts`.

## ⚠️ What cannot run in Node / CI (device-only)

`@react-native-firebase` is a **native** module. It does not load under Node,
Jest, or Vitest. The repository Vitest suite unit-tests the Firebase adapters
with the SDK mocked (`vi.mock`), and the app suites use the in-memory backend
(that's why `@bapp/repository` does not export the Firebase repos; they live
behind `@bapp/repository/firebase`). Verification against real Firebase
behaviour happens on a booted simulator/emulator: the `e2e/` suite (against
these emulators) and by hand (see "Verification handoff" below).

## Device setup (opt-in via env)

The native wiring below is applied to `apps/mobile`. It stays **dormant by
default** (the in-memory backend runs unless you opt in), so no existing flow
changes until you set `EXPO_PUBLIC_USE_FIREBASE=true`.

1. **Native SDKs added** to `apps/mobile/package.json`:
   `@react-native-firebase/{app,auth,firestore,storage,app-check,crashlytics}@^22.4.0` +
   `expo-build-properties`. App Check setup (per-developer debug token) is in
   the root `README.md`. (`packages/repository` already depended on RNFB.)

2. **Config plugins added** to `apps/mobile/app.json` under `expo.plugins`:
   `"@react-native-firebase/app"`, `"@react-native-firebase/crashlytics"`,
   `expo-build-properties` (`useFrameworks: "static"`,
   `buildReactNativeFromSource`, Android proguard rules) and the local plugins in
   `apps/mobile/plugins/` (`withAppCheck`, `withEmulatorCleartext`,
   `withGradleMemory`, `withNonModularHeaderFix`) — see `app.json` for the
   current list — with
   `ios.googleServicesFile` / `android.googleServicesFile` pointing at the native
   config files below and `extra.eas.projectId` set for EAS.

3. **Native config files committed** at `apps/mobile/`:
   `google-services.json` (Android) + `GoogleService-Info.plist` (iOS), both for
   the **real `bapp-ca44b` project** / `com.bapp.mobile` package (bucket
   `bapp-ca44b.firebasestorage.app`). ⚠️ These are **real credentials for a real
   cloud project**, not `demo-` placeholders — with `EXPO_PUBLIC_FIREBASE_EMULATOR`
   unset the app reads/writes the live backend. For emulator-only work the same
   files are fine (the SDK just needs a valid config to initialise a default app);
   the emulator vs. cloud choice is made at runtime by that env flag (step 5), not
   by these files.

4. **Build a dev client / prebuild** — RNFB does **not** work in Expo Go:
   ```bash
   npx expo prebuild          # regenerates ios/ + android/ with the plugins
   npx expo run:android       # or run:ios
   # or a real-device build:  eas build --platform android --profile preview
   ```

5. **Opt in at startup.** `App.tsx` bootstraps the Firebase backend when
   `EXPO_PUBLIC_USE_FIREBASE=true`, via
   `apps/mobile/src/services/firebaseSurveyService.ts`. Point it at the local
   emulator with `EXPO_PUBLIC_FIREBASE_EMULATOR=true` (and, on the **Android
   emulator**, `EXPO_PUBLIC_FIREBASE_EMULATOR_HOST=10.0.2.2` to reach the host).
   The ports default to those in `firebase.json`; override them with
   `EXPO_PUBLIC_FIREBASE_EMULATOR_FIRESTORE_PORT`, `_AUTH_PORT` and
   `_STORAGE_PORT` (the e2e build uses these to route through Toxiproxy).
   With the flag unset the app uses the in-memory backend exactly as before.


## Notes on the rules & indexes

- `firestore.rules` / `storage.rules` are the **v1 (loose)** rules: any
  authenticated caller (anonymous auth suffices) may read/write. They are
  replaced by the membership model — see "Survey membership" and "Security
  rules" in `packages/repository/src/FIREBASE_ARCHITECTURE.md`.
- The repository interface is **flat-id** (`findById`, `findByLocationId` carry
  no `surveyId`), so those lookups run as **collection-group queries** over the
  `locations` / `surveyors` / `observations` subcollections. `firestore.rules`
  therefore includes explicit `match /{path=**}/…` collection-group read allows,
  and `firestore.indexes.json` declares the matching collection-group single-field
  index overrides (`id`, and `locationId` on observations). The emulator does not
  enforce indexes, but production would need these.

## Media normalization & rasterization (PDF / HEIC)

Non-directly-renderable sources — **PDF** boundaries and **HEIC** photos — must
be normalized to a display-ready raster (`<Image>` can't draw a PDF, and HEIC is
unreliable on Android). Detection lives in `media/boundary-media.ts`
(`needsNormalization` = `isPdf` || `isHeic`); everything else (PNG/JPEG/WebP/GIF)
passes through as identity.

**Rasterization location is a client/hybrid decision** (per
`docs/DESIGN-boundary-media-and-flight-paths.md`, lines 414-430): a server-only
Cloud Function means a freshly-picked PDF/HEIC is **not drawable offline** on the
originating device until it round-trips. To honour offline-first, the Firebase
adapter takes an optional injected **`Rasterizer`** (`media/boundary-media.ts`):

- **With a rasterizer** (`new FirebaseMediaRepository(rasterizer)`): a
  normalization-needing source is rasterized **on-device**, the render is seeded
  into the offline cache (so `getDownloadUrl(renderRef)` hits offline), uploaded
  in the background as the canonical copy, and `upload()` returns
  `status: 'ready'` — drawable offline immediately.
- **Without one** (the current default, incl. local/emulator — no native lib):
  falls back to **server-deferred** rasterization (`renderRef: null`,
  `status: 'processing'`), and **offline drawing of PDF/HEIC is unavailable** in
  this mode. A Cloud Function would rasterize after the source lands and write
  `renderRef` + `ready` back onto the doc (none runs against the bare emulator).

**Remaining device-time work:** implement a concrete `Rasterizer` (a native PDF
renderer + HEIC transcoder) and inject it where the app composes repositories.
It must render **page 0** and **fail clearly on multi-page PDFs** (page count
isn't reliably detectable from magic bytes, so it is not pre-checked — the
rasterizer is the right place). Raster photos already work offline with no
rasterizer.

## Verification handoff (what still needs a real simulator/emulator)

None of the following could be exercised here; all need a booted device with the
emulators running:

- CRUD + `getSurveyContext` round-trips for every repository against Firestore.
- `Date` ↔ `Timestamp` conversion and `serverTimestamp()` resolution on read.
- Real-time `onSnapshot` delivery (`subscribeById` / `subscribeBySurveyId` /
  `subscribeByLocationId`), including collection-group subscriptions.
- Media: `uploadBytesResumable` with a raw `Uint8Array` and progress callbacks
  (**highest-risk** — RNFB's native upload path for in-memory bytes vs. a file
  path should be confirmed), `getDownloadURL` cache-or-download to a `file://`
  URI via `expo-file-system/legacy`, holistic `delete`, and `clearCache`.
- PDF/HEIC normalization: with no injected `Rasterizer` (the default), the
  server-deferred path returns `status: 'processing'` / `renderRef: null` and has
  **no** rasterizing Cloud Function against the bare emulator, so `renderRef`
  stays `null` locally. The on-device (client/hybrid) path needs a concrete
  `Rasterizer` — see "Media normalization & rasterization" above.

Today this is done by hand in a dev-client session with the app pointed at the
emulators, plus the `e2e/` suite. The e2e suite runs against the Auth,
Firestore and Storage emulators (started by the runner with
`--project bapp-ca44b`), so it covers survey create/lookup/join round-trips and the security rules on
the create, join and survey-status flows. It also covers offline/online sync
and lookups on a fresh device (no local cache), with lost signal and high
latency simulated by Toxiproxy between the app and the emulators. The journeys
cover media upload (each upload is checked in the Storage emulator),
observations, flight paths, admin edits, export and resuming a survey; only the
network smoke scenarios skip the photo steps. See `e2e/README.md` and "Future direction" under Testing in the
root `README.md`.

## Deferred follow-ups (tracked)

Intentionally **not** done in the local-emulator adapter — action later:

1. **Location media isn't survey-scoped.** Location photos are stored at
   `locations/{locationId}/…` (from `SurveyService.setLocationImage`), **not**
   under `surveys/{surveyId}/…`. So a `surveyId`-scoped `clearCache(surveyId)`,
   and any survey-scoped GC / GDPR completion sweep, will **miss** them — only a
   full `clearCache()` (no arg) clears them. Fix: either re-scope location media
   under `surveys/{surveyId}/locations/{locationId}/…` (aligns storage path +
   offline cache + sweep by survey), or have the sweep resolve a survey's
   locations and clear their paths too.

2. **`status: 'uploading'` + live upload progress.** The adapter emits only
   `processing`/`ready`, never `uploading`. Writing `uploading` up front — plus
   the doc-sourced, throttled progress checkpoints (design
   `DESIGN-boundary-media-and-flight-paths.md`, Option 2, lines 343-364) — needs
   a `sourceRef` *before* the upload resolves, i.e. a two-phase /
   provisional-`sourceRef` upload shape (today `upload()` derives `sourceRef`
   internally and returns it). Deferred until that shape exists; the
   `UploadOptions.onProgress` seam is already in place.

3. **Survey-completion GC + Storage sweep (now load-bearing).** The
   replace-before-`ready` fix in `setBoundaryImage`/`setLocationImage` defers
   reclamation of a superseded-but-still-`processing` media group to this sweep,
   and the arch doc needs it for GDPR Storage cleanup (Firestore TTL does not
   delete Storage objects). It **does not exist yet** — until it does, a PDF/HEIC
   replacement whose new render never reaches `ready` leaves the old group
   un-GC'd.

See also, above: the concrete native `Rasterizer` (with multi-page-PDF
fail-clear).

**Done (no longer deferred):** the launch-time sweep that re-enqueues unsent
uploads across app kills is now implemented — `FirebaseMediaRepository` persists
a pending-uploads manifest and `resumePendingUploads()` (called at startup from
`firebaseSurveyService.ts`) re-sends anything that hadn't reached Storage.
Unsent bytes and the manifest live under `documentDirectory/bapp-pending-uploads/`
(never OS-evicted, never touched by `clearCache`); `cacheDirectory/bapp-media/`
holds only re-downloadable display copies. A manifest left in the old cache
location by an earlier build is adopted on the next launch.
