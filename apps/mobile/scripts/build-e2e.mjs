#!/usr/bin/env node
// Builds the app for e2e against the emulators: `node scripts/build-e2e.mjs <ios|android> [--full]`.
//
// A native build takes 10-15 minutes, but most changes are JavaScript only. So
// the native project is fingerprinted (@expo/fingerprint: app config, plugins,
// native dependencies, patches) and, when it matches the last native build,
// only the JavaScript is rebuilt into the existing app, which is re-signed:
//   - iOS: the Hermes bundle and assets go into BAPP.app;
//   - Android: the Hermes bundle goes into the APK. Android compiles images
//     into the APK's resources, so if the bundle's images changed, it's a
//     native build instead.
// This works because every e2e scenario clears the app's data: expo-updates
// copies the embedded bundle afresh on each launch, so it can't keep an old one.
//
// Native builds are incremental where possible:
//   - iOS relies on Xcode's own build caching, and compiles for the
//     simulator's CPU only. (Not ccache: React Native's
//     ccache wrapper replaces the compiler, which defeats Xcode's caching, and
//     under Xcode 27 it doesn't reach ccache anyway.)
//   - Android uses Gradle's build cache and compiles native code for the
//     emulator's CPU only (store builds still include every architecture).
// Android always re-runs prebuild before a native build: anything else that
// prebuilds android/ drops the e2e network config (see e2e/README.md).
//
// `expo prebuild` regenerates ios/ from scratch, deleting ios/Pods and
// anything built inside ios/. Fresh pod sources make Xcode recompile every pod
// (7+ minutes instead of 1). So Xcode's build folder lives in .e2e-build/, and
// ios/Pods is moved there during prebuild and back afterwards; `pod install`
// then updates only the pods that changed.
//
// `--full` forces a native build. Other arguments go to xcodebuild / Gradle.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFingerprintAsync } from '@expo/fingerprint';

// Bump when the native build commands below change, so the next build is native.
const BUILD_RECIPE = 4;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.argv[2];
const full = process.argv.includes('--full');
const extra = process.argv.slice(3).filter((a) => a !== '--full' && a !== '--');
if (platform !== 'ios' && platform !== 'android') {
  console.error('usage: node scripts/build-e2e.mjs <ios|android> [--full]');
  process.exit(2);
}

// The e2e build talks to the emulators through Toxiproxy (see e2e/README.md).
// The Android emulator reaches the host's loopback as 10.0.2.2.
const env = {
  ...process.env,
  EXPO_PUBLIC_USE_FIREBASE: 'true',
  EXPO_PUBLIC_FIREBASE_EMULATOR: 'true',
  EXPO_PUBLIC_FIREBASE_EMULATOR_HOST: platform === 'ios' ? '127.0.0.1' : '10.0.2.2',
  EXPO_PUBLIC_FIREBASE_EMULATOR_FIRESTORE_PORT: '18080',
  EXPO_PUBLIC_FIREBASE_EMULATOR_AUTH_PORT: '19099',
  EXPO_PUBLIC_FIREBASE_EMULATOR_STORAGE_PORT: '19199',
  // The runner's stand-in for postcodes.io (e2e/src/support/postcodes.ts).
  EXPO_PUBLIC_POSTCODES_URL: `http://${platform === 'ios' ? '127.0.0.1' : '10.0.2.2'}:18099`,
  // Keep React Native's ccache wrapper out even if the shell sets USE_CCACHE.
  USE_CCACHE: '0',
};

// Simulators and emulator images match the Mac: arm64 on Apple silicon,
// x86_64 on Intel. Build native code for that CPU only, not every one.
const IOS_ARCH = process.env.E2E_IOS_ARCH ?? (process.arch === 'arm64' ? 'arm64' : 'x86_64');
const ANDROID_ABI = process.env.E2E_ANDROID_ABI ?? (process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64');

// Kept outside ios/ and android/, which prebuild regenerates (git-ignored).
const CACHE = path.join(root, '.e2e-build');
const IOS_DERIVED_DATA = path.join(CACHE, 'ios-derived-data');
const IOS_PODS = path.join(root, 'ios/Pods');
const IOS_PODS_KEPT = path.join(CACHE, 'ios-Pods');
const IOS_APP = path.join(IOS_DERIVED_DATA, 'Build/Products/Release-iphonesimulator/BAPP.app');
const ANDROID_APK = path.join(root, 'android/app/build/outputs/apk/release/app-release.apk');
// React Native's Gradle plugin writes the bundle and its images here.
const ANDROID_BUNDLE_DIRS = ['assets', 'res'].map((d) => path.join(root, 'android/app/build/generated', d, 'react/release'));
const ANDROID_BUNDLE_RES = ANDROID_BUNDLE_DIRS[1];
const artifact = platform === 'ios' ? IOS_APP : ANDROID_APK;
const stampFile = path.join(CACHE, `${platform}-native-build.json`);

function run(cmd, args, cwd = root) {
  console.log(`\n$ ${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** A hash of every file under `dir` (paths and contents). */
function treeHash(dir) {
  const hash = createHash('sha256');
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const entry of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else hash.update(path.relative(dir, p)).update('\0').update(readFileSync(p)).update('\0');
    }
  };
  walk(dir);
  return hash.digest('hex');
}

/** The newest Android build-tools directory (zipalign, apksigner). */
function buildTools() {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? path.join(homedir(), 'Library/Android/sdk');
  const versions = readdirSync(path.join(sdk, 'build-tools')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return path.join(sdk, 'build-tools', versions.at(-1));
}

const started = Date.now();
const { hash } = await createFingerprintAsync(root, { platforms: [platform] });
const native = `${BUILD_RECIPE}:${platform === 'android' ? ANDROID_ABI : IOS_ARCH}:${hash}`;
const previous = (() => {
  try { return JSON.parse(readFileSync(stampFile, 'utf8')); } catch { return null; }
})();
let jsOnly = !full && previous?.native === native && existsSync(artifact);
console.log(jsOnly
  ? `Native project unchanged since the last native build (${hash.slice(0, 12)}): rebuilding the JavaScript only.`
  : `Native build (${full ? '--full' : previous ? 'native project changed' : 'no earlier native build'}).`);

// Metro caches transformed files with the EXPO_PUBLIC_ values inlined, and the
// iOS and Android builds use different hosts: start from a clean cache.
rmSync(path.join(process.env.TMPDIR ?? tmpdir(), 'metro-cache'), { recursive: true, force: true });

const exportEmbed = (bundleOutput, assetsDest) => run('npx', ['expo', 'export:embed', '--platform', platform,
  '--dev', 'false', '--reset-cache', '--bytecode', '--bundle-output', bundleOutput, '--assets-dest', assetsDest]);

if (platform === 'ios') {
  if (jsOnly) {
    exportEmbed(path.join(IOS_APP, 'main.jsbundle'), IOS_APP);
    // Changing the bundle breaks the app's signature; sign it again the way the
    // build did (ad hoc), keeping its entitlements (associated domains for links).
    run('codesign', ['--force', '--sign', '-', '--timestamp=none', '--preserve-metadata=entitlements', IOS_APP]);
  } else {
    mkdirSync(CACHE, { recursive: true });
    // If an earlier run stopped mid-prebuild, the kept copy is the one to restore.
    if (existsSync(IOS_PODS) && !existsSync(IOS_PODS_KEPT)) renameSync(IOS_PODS, IOS_PODS_KEPT);
    run('npx', ['expo', 'prebuild', '--platform', 'ios', '--no-install']);
    if (existsSync(IOS_PODS_KEPT)) {
      rmSync(IOS_PODS, { recursive: true, force: true });
      renameSync(IOS_PODS_KEPT, IOS_PODS);
    }
    run('pod', ['install'], path.join(root, 'ios'));
    run('xcodebuild', ['-quiet', '-workspace', 'ios/BAPP.xcworkspace', '-scheme', 'BAPP', '-configuration', 'Release',
      '-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', IOS_DERIVED_DATA,
      'CODE_SIGN_IDENTITY=-', `ARCHS=${IOS_ARCH}`, 'ONLY_ACTIVE_ARCH=YES', ...extra]);
  }
} else {
  if (jsOnly) {
    const work = mkdtempSync(path.join(tmpdir(), 'bapp-e2e-apk-'));
    try {
      exportEmbed(path.join(work, 'assets/index.android.bundle'), path.join(work, 'res'));
      if (treeHash(path.join(work, 'res')) !== previous.images) {
        console.log('\nThe bundle\'s images changed since the last native build: building natively instead.');
        jsOnly = false;
      } else {
        // Replace the bundle (stored uncompressed, like Gradle stores it), then
        // align and sign with the debug key the release variant uses.
        const patched = path.join(work, 'patched.apk');
        const aligned = path.join(work, 'aligned.apk');
        copyFileSync(ANDROID_APK, patched);
        run('zip', ['-q', '-0', patched, 'assets/index.android.bundle'], work);
        const tools = buildTools();
        run(path.join(tools, 'zipalign'), ['-P', '16', '-f', '4', patched, aligned]);
        run(path.join(tools, 'apksigner'), ['sign', '--ks', path.join(root, 'android/app/debug.keystore'),
          '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--ks-key-alias', 'androiddebugkey',
          '--out', ANDROID_APK, aligned]);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  if (!jsOnly) {
    run('npx', ['expo', 'prebuild', '--platform', 'android', '--no-install']);
    // Gradle only watches apps/mobile for JavaScript changes, so edits in
    // packages/* alone would leave the old bundle "up to date": remove it.
    for (const dir of ANDROID_BUNDLE_DIRS) rmSync(dir, { recursive: true, force: true });
    run('./gradlew', [':app:assembleRelease', `-PreactNativeArchitectures=${ANDROID_ABI}`, '--build-cache', ...extra],
      path.join(root, 'android'));
  }
}

if (!jsOnly) {
  mkdirSync(path.dirname(stampFile), { recursive: true });
  const images = platform === 'android' ? treeHash(ANDROID_BUNDLE_RES) : undefined;
  writeFileSync(stampFile, `${JSON.stringify({ native, images }, null, 2)}\n`);
}
console.log(`\nBuilt ${path.relative(root, artifact)} in ${Math.round((Date.now() - started) / 1000)} s${jsOnly ? ' (JavaScript only)' : ''}.`);
