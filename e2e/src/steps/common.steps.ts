import { Before, Given } from '@wdio/cucumber-framework';
import { expect } from '@wdio/globals';

import { welcomeScreen } from '../screens/welcome.screen';
import { restartApp } from '../support/app';
import { resetState } from '../support/world';

let firstScenario = true;

// The session launches the app for the first scenario; later scenarios
// relaunch it so each one starts on the welcome screen with an empty
// in-memory backend.
Before(async () => {
    resetState();
    if (firstScenario) {
        firstScenario = false;
        return;
    }
    await restartApp();
});

Given('the app is open on the welcome screen', async () => {
    await expect(welcomeScreen.joinAsAdmin()).toBeDisplayed();
});
