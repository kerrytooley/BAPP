import fs from 'node:fs';
import path from 'node:path';
import { shared, tagExpressionFor } from './wdio.shared.conf';

// Path to the built .apk. Override with ANDROID_APP_PATH.
// Build it first (Release, wired to the Firebase emulators):
//   pnpm --filter @bapp/mobile build:e2e:android
// which writes apps/mobile/android/app/build/outputs/apk/release/app-release.apk;
// that is used when ANDROID_APP_PATH is unset.
const BUILT_APK = path.resolve(__dirname, '../apps/mobile/android/app/build/outputs/apk/release/app-release.apk');
const app =
    process.env.ANDROID_APP_PATH ??
    (fs.existsSync(BUILT_APK) ? BUILT_APK : path.resolve(__dirname, './apps/BAPP.apk'));

export const config: WebdriverIO.Config = {
    ...shared,
    cucumberOpts: { ...shared.cucumberOpts, tags: tagExpressionFor('android') },
    port: 4723,
    capabilities: [
        {
            platformName: 'Android',
            'appium:automationName': 'UiAutomator2',
            'appium:deviceName': process.env.ANDROID_DEVICE ?? 'Android Emulator',
            ...(process.env.ANDROID_AVD ? { 'appium:avd': process.env.ANDROID_AVD } : {}),
            'appium:app': app,
            // Reinstall every session: the e2e build keeps the same version, and
            // Appium otherwise skips installing it, silently testing an old build.
            'appium:enforceAppInstall': true,
            'appium:appPackage': 'com.bapp.mobile',
            'appium:autoGrantPermissions': true,
            'appium:newCommandTimeout': 240,
            'appium:uiautomator2ServerLaunchTimeout': 120000,
        },
    ],
};
