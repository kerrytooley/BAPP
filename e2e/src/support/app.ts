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
