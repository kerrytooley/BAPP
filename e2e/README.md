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

Each scenario starts from a fresh app launch (the `Before` hook in
`src/steps/common.steps.ts` restarts the app). This also clears the app's
in-memory repositories, so no backend is needed. Scenarios that need a survey
create one through the UI first, using the flows in `src/flows/`.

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
  `world.ts` (per-scenario state).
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

## Building the app binary

The runner installs a prebuilt binary onto the device. BAPP is a managed Expo
app, so generate the native project and build it first (from `apps/mobile`).

The scenarios expect the in-memory backend, so make sure
`apps/mobile/.env.local` doesn't set `EXPO_PUBLIC_USE_FIREBASE`. Expo reads that
file at build time, and the Firebase backend would point the run at the real
`bapp-ca44b` project.

```
# iOS simulator build
npx expo run:ios --configuration Release --no-bundler

# Android build
npx expo run:android --variant release --no-bundler
```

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

If Appium fails at startup with
`The requested module 'minimatch' does not provide an export named 'Minimatch'`,
`e2e/node_modules` is in an old layout. Run
`rm -rf e2e/node_modules && pnpm install` from the repo root.
