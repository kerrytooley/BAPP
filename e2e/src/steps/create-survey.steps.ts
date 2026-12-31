import { When, Then } from '@wdio/cucumber-framework';
import { browser, expect } from '@wdio/globals';

import {
    createSurveyScreen,
    saveAdminCodeScreen,
    uploadBoundaryScreen,
    reviewScreen,
    shareCodeScreen,
    termsCheckbox,
} from '../screens/admin.screen';
import {
    startNewSurvey,
    enterSurveyDetails,
    scheduleSurvey,
    saveAdminCode,
    addLeadSurveyor,
    captureSurveyorCode,
    continueAgreeingToTerms,
} from '../flows/admin';
import { tap } from '../support/actions';
import { findSurveys } from '../support/emulators';
import { state } from '../support/world';

When('the admin starts a new survey', startNewSurvey);

When(
    /^(?:the admin )?enters the survey name "(.*)" and postcode "(.*)"$/,
    enterSurveyDetails,
);

When(
    /^schedules the survey a year from today, starting at "(.*)" with sunset at "(.*)" and ending at "(.*)"$/,
    (start: string, sunset: string, end: string) => scheduleSurvey({ start, sunset, end }),
);

When('continues past the survey details', () => continueAgreeingToTerms(createSurveyScreen.continue));

When('continues without agreeing to the terms', async () => {
    await tap(createSurveyScreen.continue());
});

When('the admin agrees to the terms', async () => {
    await tap(termsCheckbox());
});

Then(/^the error "(.*)" is shown$/, async (message: string) => {
    await expect(createSurveyScreen.error(message)).toBeDisplayed();
});

Then('an admin code is shown to keep safe', saveAdminCode);

Then('the admin is warned what the admin code gives access to', async () => {
    await expect(saveAdminCodeScreen.accessWarning()).toBeDisplayed();
});

When('the admin continues past the admin code', async () => {
    await tap(saveAdminCodeScreen.continue());
});

When('skips the red line boundary upload', async () => {
    await tap(uploadBoundaryScreen.skip());
});

When(/^names the lead surveyor "(.*)"$/, addLeadSurveyor);

Then('the survey details are shown for review', async () => {
    await expect(reviewScreen.heading()).toBeDisplayed();
});

When('the admin completes the survey setup', async () => {
    await tap(reviewScreen.completeSetup());
});

Then('a shareable surveyor code is displayed', captureSurveyorCode);

Then('the surveyor code differs from the admin code', async () => {
    expect(state.surveyCode).not.toEqual(state.adminCode);
    await expect(shareCodeScreen.returnHome()).toBeDisplayed();
});

Then("the admin is told when the survey's data will be deleted", async () => {
    await expect(shareCodeScreen.deletionNotice()).toBeDisplayed();
});

// Proves the build is wired to the emulator, not the in-memory backend or the
// real project. Firestore writes are queued locally first, so poll for the sync.
// The timeout allows for the SDK backing off its reconnects after lost signal.
Then('the survey is saved in the Firebase emulator', async () => {
    await browser.waitUntil(
        async () => (await findSurveys('adminCode', state.adminCode!)).length === 1,
        {
            timeout: 60000,
            interval: 1000,
            timeoutMsg: `No survey with admin code ${state.adminCode} in the Firestore emulator. Was the app built with EXPO_PUBLIC_USE_FIREBASE=true and EXPO_PUBLIC_FIREBASE_EMULATOR=true?`,
        },
    );
    const [survey] = await findSurveys('surveyorCode', state.surveyCode!);
    expect(survey).toBeDefined();
});

Then('the start weather is saved in the Firebase emulator', async () => {
    await browser.waitUntil(
        async () => {
            const [survey] = (await findSurveys('adminCode', state.adminCode!)) as {
                fields?: { startWeather?: { mapValue?: unknown } };
            }[];
            // An unset value comes back as { nullValue: null }.
            return survey?.fields?.startWeather?.mapValue !== undefined;
        },
        { timeout: 60000, interval: 1000, timeoutMsg: 'The start weather never reached the Firestore emulator' },
    );
});

Then('the survey is not yet saved in the Firebase emulator', async () => {
    expect(await findSurveys('adminCode', state.adminCode!)).toHaveLength(0);
});
