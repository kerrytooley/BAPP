import path from 'node:path';
import { shared, tagExpressionFor } from './wdio.shared.conf';

// Path to the built .app (simulator build). Override with IOS_APP_PATH.
// Build it first (Release, wired to the Firebase emulators):
//   pnpm --filter @bapp/mobile build:e2e:ios
// then point IOS_APP_PATH at the produced `BAPP.app` in DerivedData / ios/build.
const app =
    process.env.IOS_APP_PATH ??
    path.resolve(__dirname, './apps/BAPP.app');

export const config: WebdriverIO.Config = {
    ...shared,
    cucumberOpts: { ...shared.cucumberOpts, tags: tagExpressionFor('ios') },
    port: 4723,
    capabilities: [
        {
            platformName: 'iOS',
            'appium:automationName': 'XCUITest',
            'appium:deviceName': process.env.IOS_DEVICE ?? 'iPhone 15',
            ...(process.env.IOS_VERSION
                ? { 'appium:platformVersion': process.env.IOS_VERSION }
                : {}),
            // PORTRAIT or LANDSCAPE; iPads support both (iPhones are portrait-only).
            ...(process.env.IOS_ORIENTATION
                ? { 'appium:orientation': process.env.IOS_ORIENTATION.toUpperCase() }
                : {}),
            'appium:app': app,
            'appium:autoAcceptAlerts': true,
            'appium:newCommandTimeout': 240,
            'appium:wdaLaunchTimeout': 120000,
            'appium:wdaConnectionTimeout': 120000,
        },
    ],
};
