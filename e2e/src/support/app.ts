import { driver } from '@wdio/globals';

const APP_ID = 'com.bapp.mobile';

/**
 * Launches the app as if on a phone that has never used it: no local data (so no
 * Firestore cache or recent surveys) and signed out, on the welcome screen.
 * Anything the app shows must then come from the backend, not the device.
 *
 * Firebase Auth keeps its user in the iOS keychain, which survives clearing the
 * app's data and reinstalling. A user left over from an earlier emulator run (or
 * from the real project) can't refresh its token against a fresh Auth emulator,
 * so the app never signs in again and every Firestore request fails. Clearing
 * the simulator's keychains makes the app sign in anonymously again on launch.
 */
export async function stopApp(): Promise<void> {
    await driver.terminateApp(APP_ID);
}

export async function launchOnFreshDevice(): Promise<void> {
    await driver.terminateApp(APP_ID);
    if (driver.isIOS) {
        await driver.execute('mobile: clearApp', { bundleId: APP_ID });
        await driver.execute('mobile: clearKeychains');
    } else {
        await driver.execute('mobile: clearApp', { appId: APP_ID });
    }
    await driver.activateApp(APP_ID);
}

/**
 * Opens a link on the device as if the user tapped it in a chat app. Uses the
 * app's own `bapp://` scheme: https join links only open the app once the
 * association files are live on join.bapp-app.com, which the simulator can't
 * reach.
 */
export async function openLink(url: string, { coldStart = false } = {}): Promise<void> {
    if (coldStart) await driver.terminateApp(APP_ID);
    await driver.execute('mobile: deepLink', driver.isIOS ? { url, bundleId: APP_ID } : { url, package: APP_ID });
}

// Simulators and emulators come with only these maps apps, so the app never has to offer a choice.
const MAPS_APP_ID = { ios: 'com.apple.Maps', android: 'com.google.android.apps.maps' };
const mapsAppId = () => (driver.isIOS ? MAPS_APP_ID.ios : MAPS_APP_ID.android);
const IN_FRONT = 4;

export async function waitForMapsInFront(): Promise<void> {
    await driver.waitUntil(async () => (await driver.queryAppState(mapsAppId())) === IN_FRONT, {
        timeout: 20000,
        timeoutMsg: 'The maps app never opened',
    });
}

export async function closeMaps(): Promise<void> {
    await driver.terminateApp(mapsAppId());
}

/** Switches back to the app where the user left it. */
export async function returnToApp(): Promise<void> {
    await driver.activateApp(APP_ID);
}
