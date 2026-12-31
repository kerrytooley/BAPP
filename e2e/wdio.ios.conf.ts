import fs from 'node:fs';
import path from 'node:path';
import { shared, tagExpressionFor } from './wdio.shared.conf';
import { e2eSimulator } from './src/support/simulator';

// Path to the built .app (simulator build). Override with IOS_APP_PATH.
// Build it first (Release, wired to the Firebase emulators):
//   pnpm --filter @bapp/mobile build:e2e:ios
// which writes apps/mobile/.e2e-build/ios-derived-data/…/BAPP.app; that is used when IOS_APP_PATH is unset.
const BUILT_APP = path.resolve(__dirname, '../apps/mobile/.e2e-build/ios-derived-data/Build/Products/Release-iphonesimulator/BAPP.app');
const app =
    process.env.IOS_APP_PATH ??
    (fs.existsSync(BUILT_APP) ? BUILT_APP : path.resolve(__dirname, './apps/BAPP.app'));

// A named device (IOS_DEVICE, optionally IOS_VERSION), or else the dedicated
// "BAPP e2e" simulator, reused across sessions (see src/support/simulator.ts).
function deviceCapabilities(): Record<string, string> {
    if (process.env.IOS_DEVICE) {
        return {
            'appium:deviceName': process.env.IOS_DEVICE,
            ...(process.env.IOS_VERSION ? { 'appium:platformVersion': process.env.IOS_VERSION } : {}),
        };
    }
    const { udid, version } = e2eSimulator();
    return { 'appium:deviceName': 'BAPP e2e', 'appium:udid': udid, 'appium:platformVersion': version };
}
const device = deviceCapabilities();

export const config: WebdriverIO.Config = {
    ...shared,
    cucumberOpts: { ...shared.cucumberOpts, tags: tagExpressionFor('ios') },
    port: 4723,
    capabilities: [
        {
            platformName: 'iOS',
            'appium:automationName': 'XCUITest',
            ...device,
            // PORTRAIT or LANDSCAPE; iPads support both (iPhones are portrait-only).
            ...(process.env.IOS_ORIENTATION
                ? { 'appium:orientation': process.env.IOS_ORIENTATION.toUpperCase() }
                : {}),
            // Runs the simulator without its UI app (Simulator / DeviceHub),
            // e.g. on CI, or with Xcode 27 on macOS older than 26.6, where
            // DeviceHub can't launch.
            ...(process.env.IOS_HEADLESS ? { 'appium:isHeadless': true } : {}),
            'appium:app': app,
            // Reinstall every session: the e2e build keeps the same version, and
            // Appium otherwise skips installing it, silently testing an old build.
            'appium:enforceAppInstall': true,
            'appium:autoAcceptAlerts': true,
            'appium:newCommandTimeout': 240,
            'appium:wdaLaunchTimeout': 120000,
            'appium:wdaConnectionTimeout': 120000,
        },
    ],
};
