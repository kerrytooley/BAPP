import { Given, When, Then } from '@wdio/cucumber-framework';
import { expect } from '@wdio/globals';

import { welcomeScreen } from '../screens/welcome.screen';
import { shareCodeScreen } from '../screens/admin.screen';
import {
    inputCodeScreen,
    codeConfirmationScreen,
    selectSurveyorScreen,
    confirmSurveyorDetailsScreen,
    setupCompleteScreen,
    surveyScreen,
} from '../screens/surveyor.screen';
import { setUpSurvey } from '../flows/admin';
import {
    enterSharedSurveyorCode,
    enterSurveyorCode,
    enterStartWeather,
    skipLocationPhotos,
    skipEquipmentDetails,
} from '../flows/surveyor';
import { tap, tapWhenEnabled, readText, retryUntilDisplayed } from '../support/actions';
import { openLink } from '../support/app';
import { state } from '../support/world';

Given(
    /^an admin has set up the survey "([^"]*)" in "([^"]*)" with lead surveyor "([^"]*)"$/,
    (name: string, postcode: string, lead: string) => setUpSurvey({ name, postcode, lead }),
);

Given('the admin has returned to the welcome screen', async () => {
    await tap(shareCodeScreen.returnHome());
    await expect(welcomeScreen.joinAsSurveyor()).toBeDisplayed();
});

When('the surveyor chooses to join as a surveyor', async () => {
    await tap(welcomeScreen.joinAsSurveyor());
});

When('enters the shared surveyor code', enterSharedSurveyorCode);

When(/^enters the surveyor code "(.*)"$/, enterSurveyorCode);

// The share message carries https://join.bapp-app.com/j#<code>; on the device
// the same link arrives through the app's scheme (see openLink).
When(/^the surveyor taps the survey link the admin shared( while BAPP is closed)?$/, async (closed?: string) => {
    if (!state.surveyCode) throw new Error('No surveyor code was captured from the admin flow');
    await openLink(`bapp://j#${state.surveyCode}`, { coldStart: Boolean(closed) });
});

When('the surveyor tries the code again', () =>
    retryUntilDisplayed(() => tap(inputCodeScreen.continue()), codeConfirmationScreen.heading),
);

Then(/^the surveyor sees the error "(.*)"$/, async (message: string) => {
    await expect(inputCodeScreen.error(message)).toBeDisplayed();
});

Then(
    /^the survey details "(.*)" are shown for confirmation$/,
    async (expectedTitle: string) => {
        await expect(codeConfirmationScreen.heading()).toBeDisplayed();
        expect(await readText(codeConfirmationScreen.surveyTitle())).toEqual(expectedTitle);
    },
);

When('the surveyor confirms the survey they are joining', async () => {
    // Wait for the screen first, or `~Continue` can match the code screen's button.
    await expect(codeConfirmationScreen.heading()).toBeDisplayed();
    await tapWhenEnabled(codeConfirmationScreen.continue());
});

When(/^selects the lead surveyor "(.*)"$/, async (name: string) => {
    await tap(selectSurveyorScreen.lead(name));
});

Then(
    /^their surveyor details show "(.*)" on the survey "(.*)"$/,
    async (name: string, surveyName: string) => {
        await expect(confirmSurveyorDetailsScreen.heading()).toBeDisplayed();
        await expect(confirmSurveyorDetailsScreen.text(name)).toBeDisplayed();
        await expect(confirmSurveyorDetailsScreen.text(surveyName)).toBeDisplayed();
    },
);

When('the surveyor confirms their details', async () => {
    await tapWhenEnabled(confirmSurveyorDetailsScreen.continue());
});

When(
    /^enters the start weather as "(.*)" degrees and "(Wet|Dry)"$/,
    (temperature: string, rain: 'Wet' | 'Dry') => enterStartWeather(temperature, rain),
);

When('skips the location photos', skipLocationPhotos);

When('skips the equipment details', skipEquipmentDetails);

Then('the survey setup is complete', async () => {
    await expect(setupCompleteScreen.heading()).toBeDisplayed();
});

When('the surveyor continues to the survey', async () => {
    await tap(setupCompleteScreen.next());
});

Then('they can add a new bat observation', async () => {
    await expect(surveyScreen.addObservation()).toBeDisplayed();
});
