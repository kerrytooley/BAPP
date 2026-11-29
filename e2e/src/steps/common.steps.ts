import { Before, Given } from '@wdio/cucumber-framework';
import { expect } from '@wdio/globals';

import { welcomeScreen } from '../screens/welcome.screen';
import { restartApp } from '../support/app';
import { clearFirestore } from '../support/emulators';
import { resetState } from '../support/world';

// Each scenario starts with an empty Firestore emulator and a freshly launched,
// signed-out app on the welcome screen. This includes the first scenario, so a
// user left in the keychain from an earlier run is cleared too.
Before(async () => {
    resetState();
    await clearFirestore();
    await restartApp();
});

Given('the app is open on the welcome screen', async () => {
    await expect(welcomeScreen.joinAsAdmin()).toBeDisplayed();
});
