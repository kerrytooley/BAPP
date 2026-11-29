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

| Feature | Scenarios |
| --- | --- |
| `features/create-survey.feature` | An admin creates a survey, schedules it a year ahead (date, start, sunset and end times), saves the admin code, adds a lead surveyor and gets a surveyor code to share. Also checks the required-field errors on the survey details screen. |
| `features/join-survey.feature` | Using the shared code, the lead surveyor joins, confirms the survey and their details, enters the start weather, skips the photos and equipment, and reaches the survey screen. An unknown code is rejected. |
| `features/survey-status.feature` | The admin reopens the survey with the admin code and checks the schedule, the surveyor code and the setup and surveyor rows, both before and after the lead joins. An unknown admin code shows "Survey not found". |

The app under test runs against the local **Firebase Emulator Suite** (Auth,
Firestore, Storage), so every scenario goes through the real Firebase adapters
and Firestore security rules without touching the real `bapp-ca44b` project.
The admin scenario also checks that the survey it created is stored in the
Firestore emulator. This step fails if the binary was built for the in-memory
backend or the real project.

Each scenario starts from an empty Firestore and a fresh app launch (the
`Before` hook in `src/steps/common.steps.ts` clears the emulator and restarts
the app). Scenarios that need a survey create one through the UI first, using
the flows in `src/flows/`.

The date/time picker helpers (`src/support/pickers.ts`) only work on iOS so
far. They step the native picker wheels, because typing into them is
unreliable. Android will need its own implementation before the scheduled
scenarios can run there.

## Layout

- `features/**/*.feature` — Gherkin scenarios.
- `src/steps/**/*.steps.ts` — Cucumber step definitions (glue).
- `src/screens/*.screen.ts` — page objects mapping screens to selectors.
- `src/flows/` — reusable multi-screen journeys (e.g. `setUpSurvey`,
  `joinAsLeadAndCompleteSetup`) shared by the step definitions.
- `src/support/` — `selectors.ts` (accessibility-id / testID / text lookups),
  `actions.ts` (tap / enterText with verify-and-retry / readText /
  scrollIntoView), `pickers.ts` (iOS date/time wheels), `app.ts` (restart),
  `emulators.ts` (start/stop the Firebase emulators, clear and query
  Firestore), `world.ts` (per-scenario state).
- `wdio.shared.conf.ts` + `wdio.ios.conf.ts` / `wdio.android.conf.ts` — runner
  config.

## One-time machine setup

1. Install workspace dependencies from the repo root:
   ```
   pnpm install
   ```
2. Register the Appium drivers (installing the npm package is not enough):
   ```
   pnpm --filter @bapp/e2e exec appium driver install xcuitest      # iOS
   pnpm --filter @bapp/e2e exec appium driver install uiautomator2   # Android
   ```
3. Verify native prerequisites:
   ```
   pnpm --filter @bapp/e2e appium:doctor
   ```
   - **iOS:** Xcode + Command Line Tools + an iOS Simulator runtime.
   - **Android:** Android SDK + an AVD/emulator, `ANDROID_HOME` set, `adb` on PATH.
4. Install the Firebase CLI and a JDK (21 recommended) for the emulators:
   ```
   npm i -g firebase-tools
   firebase --version && java -version
   ```
   No Firebase login or `firebase/.firebaserc` is needed. The runner passes the
   project id itself, and the Auth, Firestore and Storage emulators run fully
   offline.

## Building the app binary

The runner installs a prebuilt binary onto the device. BAPP is a managed Expo
app, so build a Release binary wired to the emulators first:

```
pnpm --filter @bapp/mobile build:e2e:ios        # iOS simulator build
pnpm --filter @bapp/mobile build:e2e:android    # Android build
```

These scripts build with `EXPO_PUBLIC_USE_FIREBASE=true` and
`EXPO_PUBLIC_FIREBASE_EMULATOR=true` (plus
`EXPO_PUBLIC_FIREBASE_EMULATOR_HOST=10.0.2.2` on Android, so the emulator
reaches the host). They clear Metro's transform cache first, because
`EXPO_PUBLIC_*` values are inlined into the bundle and Metro **doesn't
invalidate its cache when only these env vars change**. A plain
`npx expo run:ios --configuration Release` after an in-memory build can
silently produce an in-memory binary again. Extra flags are passed through,
e.g. `-- --device "iPhone 17 Pro"`.

Then point the runner at the produced artifact:

- `IOS_APP_PATH` → the built `BAPP.app` (under DerivedData / `ios/build`).
- `ANDROID_APP_PATH` → the built `.apk` (under `android/app/build/outputs/apk/...`).

If unset, the configs default to `e2e/apps/BAPP.app` / `e2e/apps/BAPP.apk`.

## Running

```
# iOS (pick a simulator you have: xcrun simctl list devices available)
IOS_APP_PATH=/path/to/BAPP.app IOS_DEVICE="iPhone 17 Pro" IOS_VERSION=26.4 \
  pnpm --filter @bapp/e2e test:ios

# A single feature
IOS_APP_PATH=/path/to/BAPP.app pnpm --filter @bapp/e2e test:ios --spec features/join-survey.feature

# Android
ANDROID_APP_PATH=/path/to/app-release.apk pnpm --filter @bapp/e2e test:android
```

Useful env overrides: `IOS_DEVICE` (default "iPhone 15") / `IOS_VERSION`,
`ANDROID_DEVICE` / `ANDROID_AVD`, `WDIO_LOG_LEVEL`, `CUCUMBER_TAGS`.

The runner starts its own Appium server on port 4723, so stop any Appium you
started by hand first. The Release build embeds the JS bundle, so rebuild the
app after changing app code.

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
  relaunches the app with the simulator's keychains cleared, so the app signs
  in anonymously against the emulator (see "stale sign-in" under
  Troubleshooting). **This wipes
  every keychain on the test simulator**, so use one you don't mind resetting.
- Emulator data lives only as long as the emulators run. Open the Emulator UI
  at http://127.0.0.1:4000 while a run is in progress to inspect it.

The project id must match the one in the app's `GoogleService-Info.plist` /
`google-services.json` (`bapp-ca44b`), because the emulators run in
single-project mode. It only namespaces local data: nothing reaches the real
project. Override it with `FIREBASE_PROJECT_ID` if the native config changes.

## Writing steps: gotchas

- **Typing:** on iOS, XCUITest sometimes drops a character. `enterText` reads
  the value back and retries. A trailing newline submits the field and
  dismisses the keyboard, because `hideKeyboard()` doesn't work on these
  inputs.
- **Merged labels:** a container with an accessibility label (e.g. a modal, or
  an `Expandable` header) hides its children. Match it with `byLabelPrefix` or
  its own label, not the inner text.
- **Quoted captures:** use `"([^"]*)"` rather than `"(.*)"` in step regexes
  when a longer step starts with the same words. Otherwise both match, and
  Cucumber skips the step as ambiguous.

## Troubleshooting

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
