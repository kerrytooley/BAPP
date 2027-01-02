# @bapp/e2e — WebdriverIO + Appium end-to-end tests

Real-device (simulator/emulator) end-to-end tests that drive the built BAPP
mobile app through the OS accessibility layer — a real user tapping real
buttons. This is distinct from the mobile Jest integration suite
(`apps/mobile/tests/features/integration`), which renders React components in
Node and simulates presses without a device.

These tests are **run locally only** — they are not wired into CI, because they
need a native toolchain (Xcode / Android SDK) and a booted simulator/emulator
that not every contributor has installed.

## What it covers

Features are split into **smoke tests** (`features/smoke/`), which cover the
core create → join → status path and the network scenarios, and **journeys**
(`features/journeys/<name>/`), one directory per user journey. Each directory
is its own wdio suite, so one journey can be run on its own (see
[Running](#running)).

### Smoke

| Feature | Scenarios |
| --- | --- |
| `smoke/create-survey.feature` | An admin creates a survey, schedules it a year ahead (date, start, sunset and end times), saves the admin code, adds a lead surveyor, gets a surveyor code to share and is told when the data will be deleted. Marks the exact site on the map, keeping the typed postcode. Also checks the required-field errors on the survey details screen. |
| `smoke/join-survey.feature` | On a different phone from the admin's, and using the shared code, the lead surveyor joins, confirms the survey and their details, enters the start weather, skips the photos and equipment, and reaches the survey screen. An unknown code is rejected. |
| `smoke/join-link.feature` | The surveyor taps the link the admin shared (`bapp://j#code`, standing in for `https://join.bapp-app.com/j#code`), with BAPP open or closed, and BAPP joins the survey. With no signal it asks them to check their connection and works on retry; a survey already joined reopens from the link offline. |
| `smoke/survey-status.feature` | The admin reopens the survey with the admin code on a different phone and checks the schedule, the surveyor code and the setup and surveyor rows, both before and after the lead joins on their own phone. An unknown admin code shows "Survey not found". |
| `smoke/patchy-signal.feature` | The phone loses signal: a survey set up offline is saved once the signal returns, and can then be joined from another phone; joining or reopening a survey offline asks the user to check their connection (not "not found"), and works when they retry with signal; setup done while offline reaches the admin once the signal returns. |
| `smoke/slow-connection.feature` | With about 1.5s added to every round trip, a survey is set up, joined from another phone through to the end of setup (showing "Joining survey…" while the code is looked up), and reopened by the admin from another phone (showing "Opening survey…"). |

### Journeys

| Suite (`features/journeys/…`) | Scenarios |
| --- | --- |
| `media-upload` | The admin uploads a red line boundary from the photo library and pins the lead on it; the surveyor adds the front view and equipment photos from the library. Each upload is checked in the Storage emulator. |
| `observations` | From the survey screen the surveyor adds an observation (counts, emergence, frequency, direction, notes), edits it, adds another seen bat, undoes it, swipes to delete, and gets the frequency range error. Each change is checked in Firestore. Also checks that bat types already recorded at the location are listed first under "Recently used", most recently seen first, and that this section is hidden until the first one. |
| `flight-paths` | On a survey with a red line boundary, the surveyor draws an overhead flight path on an observation, and reuses it on a second observation. Firestore stores one shared path. |
| `admin-edit` | From the survey status screen the admin renames the survey, adds, renames and removes surveyors (checking the order on screen and in Firestore), and replaces the red line boundary. |
| `site-pin` | The admin finds the site on the map without typing a postcode, and the pin fills in the postcode and the dusk times; and moves the pin of an existing survey. Each saved pin is checked in Firestore. |
| `export` | The admin exports the report and saves it to Files. The test unzips the download and checks its name, files, that every image decodes, the spreadsheet's sheets and rows, and that the HTML report renders in Chrome with its images and a flight path. On Android only the share sheet is checked. |
| `resume` | The surveyor leaves and comes back through the recent surveys menu: part-way through setup, with skipped steps (the setup-incomplete reminder), with a complete setup, and after the survey has ended. |
| `add-visit` | The admin adds another visit to a site they've surveyed: the boundary and positions are copied without names, a different team is set up, and the first visit is unchanged. Also covers joining with the new code, backing out, adding a visit offline, and telling the visits apart in the recent surveys menu and on the status screen, as an admin and as a surveyor. |
| `rollout` | The 1.1 membership rollout: a survey made by 1.0 (seeded in its shape) opens before the backfill, after it, and after the switch-over; a new survey is set up, joined and reopened under the switch-over rules; the admin deletes a survey; a surveyor's phone is told when the survey is deleted elsewhere; a surveyor re-enters their code without signal. The migrations run through `firebase/admin`'s CLI against the emulators only. |

**Rules.** Scenarios run under the adoption rules (`firebase/firestore.rules`
and `storage.rules`, live while 1.0 and 1.1 coexist). Scenarios tagged
`@membership-rules` run under the rules deployed at the switch-over
(`firestore.membership.rules`, `storage.membership.rules`), and
`E2E_RULES=membership` runs every scenario under them — run the smoke suite
that way at checkpoints to check that existing journeys survive the
switch-over. The `Before` hook loads the rules into the emulators.

Scenarios tagged `@ios-only` / `@android-only` are skipped on the other
platform. The iOS-only ones need the simulator's photo library or file system
(adding photos, saving to Files). Scenarios tagged `@site-map` place a pin on a
real map. On Android they are skipped unless `GOOGLE_MAPS_ANDROID_API_KEY` is
set, both when the app is built and when the tests run: without a valid key
Google's map stays blank and never reports being moved.

The app under test runs against the local **Firebase Emulator Suite** (Auth,
Firestore, Storage), so every scenario goes through the real Firebase adapters
and Firestore security rules without touching the real `bapp-ca44b` project.
The admin scenario also checks that the survey it created is stored in the
Firestore emulator. This step fails if the binary was built for the in-memory
backend or the real project.

Each scenario starts with a good connection, an empty Firestore and the app
launched as if on a new phone (the `Before` hook in `src/steps/common.steps.ts`
resets the network proxy, clears the emulator, clears the app's data and
keychain, and waits for the app to sign in).

**Seeded surveys.** Most scenarios start from a survey that "has been set up"
(`Given the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice" has
been set up`, also with a red line boundary or a schedule). `src/support/seed.ts`
writes it straight into the emulators as an admin's phone leaves it after
setup: the survey, its codes and join codes, the lead surveyor and, with a
boundary, the image in Storage and the lead's pinned location. The phone the
scenario starts on has never seen it, as if another phone had set it up.
Seeding takes well under a second, where the admin flow on screen takes about
13s, plus about 7s to relaunch as a second phone.

Setting up a survey through the app (`Given an admin has set up the survey …`,
using the flows in `src/flows/`) stays covered by `create-survey`, the boundary
scenario in `media-upload`, the offline set-up in `patchy-signal`, the slow
connection set-up and the switch-over scenario in `rollout`. `create-survey`
and `media-upload` also check that the survey the app saved has the same
document paths, field names and value types as a seeded one (`the saved survey
has the same shape as a seeded one`), so the seeder can't drift from the app
unnoticed. If the app's data model changes, update `seed.ts` with it.

**Different phones.** There's only one simulator, so "opens the app on a
different phone" waits until the survey in the emulator has stopped changing
(the first phone has synced its queued writes), then clears the app's data and
relaunches it. The survey then has to come from Firebase, not the device's
cache, as it would for a second person.

**Network conditions.** The app reaches the emulators through
[Toxiproxy](https://github.com/Shopify/toxiproxy), so steps can cut the
signal ("the phone loses signal" / "the phone gets signal again") or slow it
down ("the connection to Firebase has 1500ms of latency"). See
[The network proxy](#the-network-proxy).

The date/time picker helpers (`src/support/pickers.ts`) step the native picker
wheels one item at a time. iOS has wheel pickers that
open inline; Android has a spinner dialog of `NumberPicker`s (stepped by
tapping the neighbouring value) that is confirmed with OK. Android times are
typed instead, because the wheels intermittently stop responding after a few
taps: real key presses go into the hour box, Tab moves focus to the minute
box (a wheel only takes a typed value when its box loses focus, so setting
the text directly doesn't stick), and OK commits the minute. The Android
dialogs ignore touches injected by UiAutomator2 (element clicks,
`clickGesture` and W3C actions), so the picker helpers tap with
`adb shell input tap` through Appium's `mobile: shell`, which needs the
relaxed security that `wdio.shared.conf.ts` turns on. Text entry on
Android submits with an IME "done" action, because a trailing `\n` ends up in
the field.

## Layout

- `features/smoke/*.feature`, `features/journeys/<suite>/*.feature` — Gherkin
  scenarios.
- `fixtures/` — the images that photo-library steps add to the simulator
  (boundary, front view, equipment).
- `src/steps/**/*.steps.ts` — Cucumber step definitions (glue).
- `src/screens/*.screen.ts` — page objects mapping screens to selectors.
- `src/flows/` — reusable multi-screen journeys (e.g. `setUpSurvey`,
  `joinAsLeadAndCompleteSetup`) shared by the step definitions.
- `src/support/` — `selectors.ts` (accessibility-id / testID / text lookups),
  `actions.ts` (tap / enterText with verify-and-retry / readText /
  scrollIntoView / gestures), `pickers.ts` (iOS and Android date/time wheels),
  `app.ts` (relaunch as a new phone), `device.ts` (photo library, system
  alerts, native sheets), `emulators.ts` (start/stop the Firebase emulators,
  clear and query Firestore and Storage, wait for sign-in and sync),
  `export.ts` (save the report to Files, unzip it, check images, read the
  spreadsheet, render the HTML), `network.ts` (start/stop Toxiproxy, drop the
  signal, add latency), `postcodes.ts` (a stand-in for postcodes.io), `world.ts` (per-scenario state).
- `wdio.shared.conf.ts` + `wdio.ios.conf.ts` / `wdio.android.conf.ts` — runner
  config.

## One-time machine setup

1. Install workspace dependencies from the repo root:
   ```
   pnpm install
   ```
2. The Appium drivers come from `e2e/package.json`. A `postinstall` script
   (`scripts/link-appium-drivers.cjs`) links any driver pnpm hoisted to the
   repo root into `e2e/node_modules`, where Appium looks for them. Check with:
   ```
   pnpm --filter @bapp/e2e exec appium driver list --installed
   ```
   **Don't run `appium driver install`.** It runs npm inside the pnpm-managed
   `e2e/` folder and replaces dependencies with versions the lockfile doesn't
   pin. That broke XCUITest with "Cannot read properties of undefined (reading
   'UID')". If it happens, delete `e2e/node_modules` and `e2e/package-lock.json`
   and run `pnpm install` again.

   `e2e/package.json` pins `appium-uiautomator2-driver` to 8.x, the last
   major release that supports Appium 3. Version 9 and later need Appium 4.
3. Verify native prerequisites:
   ```
   pnpm --filter @bapp/e2e appium:doctor
   ```
   - **iOS:** Xcode + Command Line Tools + an iOS Simulator runtime.
   - **Android:** Android SDK + an AVD/emulator, `ANDROID_HOME` set, `adb` on PATH.
4. Install the Firebase CLI and JDK 25 for the emulators:
   ```
   npm i -g firebase-tools
   firebase --version && java -version
   ```
   No Firebase login or `firebase/.firebaserc` is needed. The runner passes the
   project id itself, and the Auth, Firestore and Storage emulators run fully
   offline.
5. Install Toxiproxy, which simulates a poor connection between the app and the
   emulators:
   ```
   brew install toxiproxy
   toxiproxy-server --version
   ```
   (On Linux, use the release binaries from
   https://github.com/Shopify/toxiproxy/releases.)

## Building the app binary

The `pnpm e2e` command below builds a Release binary wired to the emulators
when one is missing. To build it yourself:

```
pnpm --filter @bapp/mobile build:e2e:ios        # iOS simulator build
pnpm --filter @bapp/mobile build:e2e:android    # Android build
```

These scripts build with `EXPO_PUBLIC_USE_FIREBASE=true` and
`EXPO_PUBLIC_FIREBASE_EMULATOR=true`, and point the app at the Toxiproxy ports
rather than the emulators' own (`EXPO_PUBLIC_FIREBASE_EMULATOR_FIRESTORE_PORT=18080`,
`_AUTH_PORT=19099`, `_STORAGE_PORT=19199`). The host is `127.0.0.1` on iOS and
`10.0.2.2` on Android, so the Android emulator reaches the host machine. They clear Metro's transform cache first, because
`EXPO_PUBLIC_*` values are inlined into the bundle and Metro **doesn't
invalidate its cache when only these env vars change**. A plain
`npx expo run:ios --configuration Release` after an in-memory build can
silently produce an in-memory binary again. Extra flags are passed to
`xcodebuild` / Gradle, e.g. `-- --info`.

**Both scripts rebuild the JavaScript only when they can.** A native build
takes 10–15 minutes. The script fingerprints the native project with
`@expo/fingerprint` (app config, plugins, native dependencies, patches). When
the fingerprint matches the last native build, it rebuilds just the Hermes
bundle into the existing app and re-signs it, in about a minute: into
`BAPP.app` (with its assets) on iOS, and into the APK on Android, signed with
the debug key the release variant uses. Android compiles images into the APK's
resources, so if the bundle's images changed, Android does a native build
instead. Any change to `app.json`, plugins or native dependencies also triggers
a native build. To force one, add `-- --full`. Patching is safe because every
scenario clears the app's data, so `expo-updates` copies the embedded bundle
afresh on each launch.

**Native iOS builds compile for the simulator's CPU only** (`ARCHS=arm64` on
Apple silicon, `x86_64` on Intel, or set `E2E_IOS_ARCH`). A Release build for
"any iOS Simulator" otherwise compiles everything twice, once per CPU.

**Native iOS builds don't use ccache.** React Native's ccache wrapper replaces
the compiler, which stops Xcode's own build caching working, and under Xcode 27
the wrapper never reaches ccache anyway: with it, every native build recompiled
from scratch (about 40 minutes). The script sets `USE_CCACHE=0`.

**Prebuild no longer forces a full rebuild.** `expo prebuild` regenerates
`ios/` from scratch, deleting `ios/Pods` and anything built inside `ios/`, so
Xcode recompiled every pod each time. Xcode's build folder now lives in
`apps/mobile/.e2e-build/` (git-ignored), and `ios/Pods` is moved there during
prebuild and back afterwards, so `pod install` updates only the pods that
changed.

**Native Android builds** call Gradle directly (`:app:assembleRelease`, so no
device needs to be running) with Gradle's build cache, and compile native code
for the emulator's CPU only: `arm64-v8a` on Apple silicon, `x86_64` on Intel,
or set `E2E_ANDROID_ABI`. Store builds still include every architecture.

The Android script also runs `expo prebuild --platform android` first, for two
reasons:

- **A stale `android/` crashes on launch.** `android/` is gitignored and
  generated from `app.json`, so an old copy can be missing newer native
  config. One without the Crashlytics Gradle plugin crashes with "The
  Crashlytics build ID is missing".
- **Android release builds block plain HTTP**, which the emulators speak. In
  e2e mode, `plugins/withEmulatorCleartext.js` adds a network security config
  that allows HTTP only to the emulator host, `localhost` and `127.0.0.1`. Any
  other prebuild removes it again, and EAS builds never set
  `EXPO_PUBLIC_FIREBASE_EMULATOR`.

Before a native build it also deletes the previous JS bundle output
(`android/app/build/generated/{assets,res}/react/release`). React Native's
Gradle plugin only watches `apps/mobile` for changes, so edits in `packages/*`
alone would otherwise leave the bundle "UP-TO-DATE" and ship the old JS.

A first Android build downloads the NDK and takes 15–30 minutes.

The build outputs are:

- `IOS_APP_PATH` → the built `BAPP.app`, at `apps/mobile/.e2e-build/ios-derived-data/Build/Products/Release-iphonesimulator/BAPP.app`. The build uses `xcodebuild` (ad-hoc signed) because `expo run:ios` asks for a signing certificate once the app has Associated Domains.
- `ANDROID_APP_PATH` → the built `.apk` (under `android/app/build/outputs/apk/...`).

If unset, the iOS config uses the app built by `build:e2e:ios`
(`apps/mobile/.e2e-build/ios-derived-data/Build/Products/Release-iphonesimulator/BAPP.app`) when it
exists, else `e2e/apps/BAPP.app`; likewise Android uses
`apps/mobile/android/app/build/outputs/apk/release/app-release.apk`, else `e2e/apps/BAPP.apk`.

## Running

From the repository root or `apps/mobile`, choose the platform and optionally a suite:

```
pnpm e2e ios
pnpm e2e android --suite smoke
pnpm e2e ios --suite smoke --device
pnpm e2e android --device Pixel_8_API_35
```

Without `--device`, iOS uses a booted simulator or the first available
simulator; Android uses the first available Android virtual device (AVD).
Pass `--device` by itself for an interactive device list, or provide an exact
simulator name, simulator UDID, or AVD name. If a simulator name occurs in
multiple runtimes, select it from the list or use its UDID. Only simulators
and AVDs are supported by this command, not physical devices.

The command finds the app in the build output locations above and builds it
if missing. It reuses existing builds, so add `--build` after changing app
code to rebuild before testing. Other options such as `--spec` are passed
through to WebdriverIO. The native toolchain, Firebase CLI, Java, and Toxiproxy
still need the one-time setup above. Run with Node 22 or 24; when invoked with
an incompatible Node version, the runner also checks for a compatible Node
installed in `PNPM_HOME`. On macOS, if the active Java is older than 25, it
uses a Homebrew `openjdk@25` installation when available.

The lower-level commands remain available:

```
# iOS (pick a simulator you have: xcrun simctl list devices available)
IOS_APP_PATH=/path/to/BAPP.app IOS_DEVICE="iPhone 17 Pro" IOS_VERSION=26.4 \
  pnpm --filter @bapp/e2e test:ios

# One suite: smoke, journeys, or a journey directory name (e.g. export)
IOS_APP_PATH=/path/to/BAPP.app pnpm --filter @bapp/e2e test:ios --suite export

# A single feature, or scenarios whose name contains some text
IOS_APP_PATH=/path/to/BAPP.app pnpm --filter @bapp/e2e test:ios --spec features/smoke/join-survey.feature
IOS_APP_PATH=/path/to/BAPP.app pnpm --filter @bapp/e2e test:ios --suite observations --cucumberOpts.name "deletes"

# Android (boot the AVD first; `adb devices` lists its name)
ANDROID_APP_PATH=$PWD/apps/mobile/android/app/build/outputs/apk/release/app-release.apk \
  ANDROID_DEVICE=emulator-5554 pnpm --filter @bapp/e2e test:android
```

Don't put `--` before `--suite`/`--spec`: pnpm passes it through and wdio
then ignores the options that follow, running everything.

**Devices.** Without `IOS_DEVICE`, iOS runs use a dedicated "BAPP e2e"
simulator (the newest iPhone on the newest iOS runtime), created on the first
run and reused after that (`src/support/simulator.ts`). Naming a device that
doesn't exist would make Appium create and delete a new simulator for every
feature file, so each one cold-boots (about a minute) and its first scenario
runs on a device that has never launched anything. Each session reinstalls the
app (`enforceAppInstall`): the e2e build's version never changes, and Appium
otherwise keeps whatever build is already installed.

On the Android emulator, turn off the captive-portal check once, so Android
stops re-testing a connection that can't reach the internet:
`adb shell settings put global captive_portal_mode 0`.

Useful env overrides: `IOS_DEVICE` (a simulator by name) / `IOS_VERSION`,
`ANDROID_DEVICE` / `ANDROID_AVD`, `WDIO_LOG_LEVEL`, `CUCUMBER_TAGS` (an extra
tag expression, combined with the platform's `not @ios-only` /
`not @android-only`), `IOS_ORIENTATION` (`PORTRAIT` or `LANDSCAPE`; for
iPads, e.g. `IOS_DEVICE="iPad Pro 13-inch (M5)" IOS_ORIENTATION=LANDSCAPE`),
`E2E_FAIL_FAST=1` (stop at the first failing scenario),
`IOS_HEADLESS=1` (runs the simulator without its UI app; needed with Xcode 27
on macOS older than 26.6, where DeviceHub can't launch). The first iOS run
after an Xcode upgrade builds WebDriverAgent and can time out; run it again.

When a step fails, the runner saves a screenshot and the page source XML to
`e2e/screenshots/` (gitignored), named after the scenario and step. The XML
shows every element's label, `visible` flag and position, which is usually
enough to tell a wrong selector from an element that is hidden or off screen.
Set `E2E_SCREENSHOTS=all` to also screenshot every passing step, numbered in
run order under `e2e/screenshots/steps/`, to review layouts (e.g. on iPad).

The `export` journey needs Google Chrome installed (it renders the HTML
report headless, through a second WebDriver session) and uses macOS `sips` to
decode the images.

The runner starts its own Appium server on port 4723, so stop any Appium you
started by hand first. The Release build embeds the JS bundle, so rebuild the
app after changing app code.

### Fast loop for one failing scenario

A full smoke run takes about 13 minutes. While troubleshooting, run only the
scenario you're working on:

1. **Keep the emulators running** in another terminal, so each run skips their
   start-up (the runner reuses them):
   `cd firebase && npx firebase emulators:start --only auth,firestore,storage --project bapp-ca44b`
2. **Tag the scenario** `@focus` in its `.feature` file (don't commit the tag).
3. **Run the focused scenarios**. This stops at the first failure, and uses the
   app built by `build:e2e:ios` when `IOS_APP_PATH` isn't set:

   ```
   pnpm --filter @bapp/e2e test:ios:focus
   E2E_RULES=membership pnpm --filter @bapp/e2e test:ios:focus
   ```

   `test:android:focus` does the same on Android. To narrow it further, add
   `--spec features/…/x.feature` so the other feature files aren't loaded.
4. **Rebuild only after app changes.** Changes to steps, flows or support code
   take effect on the next run without a rebuild.

`E2E_FAIL_FAST=1` on its own stops any run at its first failing scenario.

**Reading the app's logs after a run (iOS).** The simulator keeps only errors
by default. Keep the app's debug lines (the `[firebase]` repository log) once
per simulator, then read them back after any run:

```
xcrun simctl spawn booted log config --subsystem com.facebook.react.log --mode "level:debug,persist:debug"
xcrun simctl spawn booted log show --last 20m --style compact --debug --info \
  --predicate 'subsystem == "com.facebook.react.log"' > /tmp/app.log
```

Each app launch is a new process (`BAPP[pid:…]`), so a scenario's lines can be
picked out by pid and time. For the native Firestore SDK's own log (streams,
credential changes, each listen and write), build with
`EXPO_PUBLIC_FIRESTORE_DEBUG=true pnpm build:e2e:ios`, run the `log config`
line above for `--subsystem com.google.firebase` too, and add
`OR subsystem == "com.google.firebase"` to the predicate. A `log stream`
started before the run misses lines, because Appium relaunches the app between
scenarios.

Most of a scenario's time goes on its setup steps. Surveys are seeded where
another feature covers making them through the app (see "Seeded surveys"
above); a surveyor's progress isn't seeded, as each journey drives it.

### The Firebase emulators

The runner manages the emulators itself (`src/support/emulators.ts`, wired into
`onPrepare`/`onComplete` in `wdio.shared.conf.ts`):

- If an Emulator Suite with Auth, Firestore and Storage is already running,
  the run reuses it and leaves it running. Start it with the app's project id
  (`cd firebase && firebase emulators:start --project bapp-ca44b`), not a
  `demo-` id from `.firebaserc`, so the app, the runner and the Emulator UI all
  see the same data. Otherwise the runner starts one with
  `firebase emulators:start --only auth,firestore,storage --project bapp-ca44b`
  and stops it when the run ends.
- Before each scenario the runner deletes every Firestore document. It also
  relaunches the app with its data and the simulator's keychains cleared, so
  the app has no cached surveys and signs in anonymously against the emulator
  (see "stale sign-in" under Troubleshooting). **This wipes
  every keychain on the test simulator**, so use one you don't mind resetting.
- Emulator data lives only as long as the emulators run. Open the Emulator UI
  at http://127.0.0.1:4000 while a run is in progress to inspect it.

### The network proxy

The runner also manages Toxiproxy (`src/support/network.ts`). It reuses a
`toxiproxy-server` already listening on port 8474, or starts one and stops it
when the run ends. It then creates four proxies, which the e2e build talks to:

| Proxy | App connects to | Forwards to |
| --- | --- | --- |
| `firestore` | 127.0.0.1:18080 | 127.0.0.1:8080 |
| `auth` | 127.0.0.1:19099 | 127.0.0.1:9099 |
| `storage` | 127.0.0.1:19199 | 127.0.0.1:9199 |
| `postcodes` | 127.0.0.1:18099 | 127.0.0.1:8099 |

`postcodes` forwards to a stand-in for postcodes.io that the runner starts
(`src/support/postcodes.ts`), so scenarios don't depend on a public service. It
knows only the postcodes the pin scenarios use, and gives every pin the same
nearest one. The map tiles still come from Apple or Google.

Losing signal disables the proxies (open connections close and new ones are
refused); latency adds a `latency` toxic each way. Every scenario starts with
the proxies reset. The runner's own calls to the emulators skip the proxy.

Caveats:

- A phone whose very first launch is offline can't sign in anonymously until a
  later launch, so its writes are rejected once the signal returns. The
  scenarios avoid this: each new phone waits for its sign-in before a step
  drops the signal.
- Storage download URLs point at the emulator directly, not the proxy, so the
  network scenarios skip photo uploads. The media journeys upload with a good
  connection.
- After the signal returns, the Firestore SDK reconnects on its own backoff
  timer, so a sync can take a few seconds. The "saved in the Firebase emulator"
  step waits up to 60s.

The project id must match the one in the app's `GoogleService-Info.plist` /
`google-services.json` (`bapp-ca44b`), because the emulators run in
single-project mode. It only namespaces local data: nothing reaches the real
project. Override it with `FIREBASE_PROJECT_ID` if the native config changes.

## Writing steps: gotchas

- **Typing:** on iOS, XCUITest sometimes drops a character. `enterText` reads
  the value back and retries. A trailing newline submits the field and
  dismisses the keyboard, because `hideKeyboard()` doesn't work on these
  inputs.
- **Merged labels:** an accessible container (e.g. an `Expandable` header)
  hides its children. Match it with `byLabelPrefix` or its own label, not the
  inner text. `ConfirmModal` is deliberately not accessible as a whole, so its
  title, message and buttons (e.g. `~OK`) can each be found.
- **Bottom sheets:** `@gorhom/bottom-sheet` makes the whole sheet one
  accessible element ("Bottom Sheet") by default, hiding its contents. The
  app's sheets set `accessible={false}` so their titles and controls can be
  found.
- **Photo picker:** iOS sorts it by creation date, newest first, and the
  picker cells report `visible="false"`, so `pickNewestPhoto` taps by
  position. `addPhotoToLibrary` writes a fresh copy of the fixture, because a
  macOS file copy keeps the original's date and the photo would sort as old.
- **Off-screen elements:** iOS keeps scrolled-away elements in the tree with
  `visible="false"`. Use `scrollIntoView(el)` (scrolls down the page) or
  `scrollIntoView(el, 'down')` (back up) before asserting `toBeDisplayed`.
- **Loading overlay:** after a slow action (creating, joining, opening,
  uploading) the app shows a full-screen loader that blocks touches; it waits
  150ms before showing and then stays for at least 400ms. On Android the screen
  underneath stays in the tree, so `tap`, `tapWithin` and `enterText` first
  call `waitForLoadingToFinish()`. Continue on the survey confirmation and
  surveyor details screens stays disabled until the survey loads, so tap it
  with `tapWhenEnabled`.
- **Quoted captures:** use `"([^"]*)"` rather than `"(.*)"` in step regexes
  when a longer step starts with the same words. Otherwise both match, and
  Cucumber skips the step as ambiguous.

## Troubleshooting

- **"Toxiproxy isn't reachable" / "Couldn't start toxiproxy-server"**:
  install it (`brew install toxiproxy`). If another `toxiproxy-server` holds
  port 8474 or one of the proxy ports, stop it.
- **Every scenario fails at the first Firebase call, or the app never signs
  in**: the binary wasn't built with the proxy ports, or the proxies aren't
  running. Rebuild with `build:e2e:ios` / `build:e2e:android` (not a plain
  `expo run`). On Android, `adb logcat | grep -i cleartext` showing
  "Cleartext HTTP traffic to 10.0.2.2 not permitted" means `android/` wasn't
  prebuilt in e2e mode; `build:e2e:android` does that for you.
- **Android: "MainActivity never started" / "BAPP keeps stopping"**: check
  `adb logcat -b crash`. "The Crashlytics build ID is missing" means a stale
  `android/`. Rebuild with `build:e2e:android`, which re-runs prebuild.
- **Android: "Gradle build daemon disappeared unexpectedly"**: Gradle ran out
  of memory, which is likely on a 16 GB machine with the emulator running.
  Close other apps and re-run; a second run resumes from the build cache.
- **"… is uploaded to Firebase Storage" fails with an empty list, or seeding
  a boundary fails with "Couldn't upload … 500"**: the Storage emulator keeps
  its files under `$TMPDIR/firebase/storage`, and a long-running emulator breaks
  if that folder is cleaned up (by a disk clean-up, say). Restart the emulators,
  or recreate the folder with `mkdir -p "$TMPDIR/firebase/storage/blobs"`.
- **"No survey with admin code … in the Firestore emulator"**: the binary
  isn't using the emulators. It was built for the in-memory backend, or from a
  stale Metro cache. Rebuild with `pnpm --filter @bapp/mobile build:e2e:ios`.
- **Admin code is blank / "Expected pattern … Received string: """**: the app
  reached the emulators but couldn't read or write. In the simulator log
  (`xcrun simctl spawn booted log show --last 5m --predicate 'process == "BAPP"'`)
  look for `[FirebaseFirestore] … Stream error`. The usual cause is a **stale
  sign-in**: a Firebase Auth user left in the keychain from the real project or
  an earlier emulator run. The runner clears the keychain before every
  scenario, so this mostly affects manual testing. Fix it with
  **Device > Erase All Content and Settings** in the Simulator, or with
  `xcrun simctl keychain booted reset`.
- **"Firebase emulators are already running without …"**: an Emulator Suite is
  running with some emulators missing. Stop it, or restart it with Auth,
  Firestore and Storage.
- **"The Firebase emulators exited during startup"**: the error shows the CLI
  output. Check that `firebase` and `java` are on your `PATH` and that ports
  4400, 8080, 9099 and 9199 are free (`lsof -iTCP:8080 -sTCP:LISTEN`).
- `AppCheck failed: … AppAttestProvider is not supported` in the simulator log
  is harmless noise. The native App Check provider is registered at launch, but
  the emulators don't enforce App Check.

If Appium fails at startup with
`The requested module 'minimatch' does not provide an export named 'Minimatch'`,
`e2e/node_modules` is in an old layout. Run
`rm -rf e2e/node_modules && pnpm install` from the repo root.
