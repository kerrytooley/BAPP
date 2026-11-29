import { driver } from '@wdio/globals';

const APP_ID = 'com.bapp.mobile';

/**
 * Relaunches the app so the scenario starts on the welcome screen, signed out.
 *
 * Firebase Auth keeps its user in the iOS keychain, which survives app restarts
 * and reinstalls. A user left over from an earlier emulator run (or from the
 * real project) can't refresh its token against a fresh Auth emulator, so the
 * app never signs in again and every Firestore request fails. Clearing the
 * simulator's keychains makes the app sign in anonymously again on launch.
 * Android needs nothing here: Appium clears the app's data when the session starts.
 */
export async function restartApp(): Promise<void> {
    await driver.terminateApp(APP_ID);
    if (driver.isIOS) await driver.execute('mobile: clearKeychains');
    await driver.activateApp(APP_ID);
}
