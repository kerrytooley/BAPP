import { driver } from '@wdio/globals';

const APP_ID = 'com.bapp.mobile';

/**
 * Relaunches the app. The e2e build uses the in-memory backend, so this also
 * discards every survey created by the previous scenario.
 */
export async function restartApp(): Promise<void> {
    await driver.terminateApp(APP_ID);
    await driver.activateApp(APP_ID);
}
