import { Given, Then, When } from '@wdio/cucumber-framework';
import { expect } from '@wdio/globals';

import { welcomeScreen } from '../screens/welcome.screen';
import { tap, scrollIntoView } from '../support/actions';
import { tapLowest } from '../support/device';
import { launchOnFreshDevice } from '../support/app';
import {
    countAuthUsers,
    eventually,
    findSurveys,
    loadRules,
    waitForNewSignIn,
} from '../support/emulators';
import {
    deleteSurveyElsewhere,
    documentExists,
    runMigration,
    runSwitchOverMigrations,
    seedLegacySurvey,
    surveyMembers,
} from '../support/rollout';
import { byId, byTestId, byText } from '../support/selectors';
import { state } from '../support/world';

const LEGACY_ID = 'legacy-survey-1';

Given(
    /^a survey "([^"]*)" in "([^"]*)" with lead surveyor "([^"]*)" was made with version 1\.0$/,
    async (name: string, postcode: string, lead: string) => {
        const codes = { adminCode: 'oldad1', surveyorCode: 'oldsv1' };
        await seedLegacySurvey({ id: LEGACY_ID, ...codes, name, postcode, lead });
        Object.assign(state, { adminCode: codes.adminCode, surveyCode: codes.surveyorCode, surveyName: name, postcode, lead });
    },
);

Given('the operator has run the backfill migrations', async () => {
    await runMigration('expires-at');
    await runMigration('membership');
});

Given('the operator has switched over to the membership rules', async () => {
    await runSwitchOverMigrations();
    await loadRules('membership');
    // Phones pick up the new settings (legacy codes off) when the app next starts.
    const users = await countAuthUsers();
    await launchOnFreshDevice();
    await waitForNewSignIn(users);
    await expect(welcomeScreen.joinAsAdmin()).toBeDisplayed();
});

Then('this phone has become a member of the survey', async () => {
    await eventually(() => surveyMembers(LEGACY_ID), (members) => expect(members?.memberUids).toHaveLength(1));
});

Then('this phone has become an admin of the survey', async () => {
    await eventually(() => surveyMembers(LEGACY_ID), (members) => expect(members?.adminUids).toHaveLength(1));
});

When('the admin deletes the survey', async () => {
    const link = byTestId('delete-survey');
    await scrollIntoView(link, 'down');
    await tap(link);
    await expect(byText('Delete this survey?')).toBeDisplayed();
    await tap(byId('Delete'));
});

Then('the welcome screen is shown', async () => {
    await expect(welcomeScreen.joinAsAdmin()).toBeDisplayed();
});

Then('the survey is gone from the Firebase emulator', async () => {
    const { adminCode, surveyCode } = state;
    if (!adminCode || !surveyCode) throw new Error('No codes were captured from the admin flow');
    await eventually(
        async () => ({
            surveys: await findSurveys('adminCode', adminCode),
            adminCode: await documentExists(`joinCodes/${adminCode}`),
            surveyorCode: await documentExists(`joinCodes/${surveyCode}`),
        }),
        (left) => expect(left).toEqual({ surveys: [], adminCode: false, surveyorCode: false }),
    );
});

When('the admin deletes the survey on their own phone', async () => {
    const { adminCode, surveyCode } = state;
    if (!adminCode || !surveyCode) throw new Error('No codes were captured from the admin flow');
    const [survey] = (await findSurveys('adminCode', adminCode)) as { name: string }[];
    if (!survey) throw new Error(`No survey with admin code ${adminCode} in the Firestore emulator`);
    await deleteSurveyElsewhere(survey.name.split('/').pop()!, [adminCode, surveyCode]);
});

Then('the surveyor is told the survey is no longer available', async () => {
    await byText('Survey no longer available').waitForDisplayed({ timeout: 30_000 });
});

When('the surveyor removes it from this phone', async () => {
    await tap(byId('Remove from this device'));
});

When('the surveyor goes back to the welcome screen', async () => {
    await tap(byId('Return home'));
    // Some screens ask first; the confirm button shares the header button's label.
    if (await byText('Return home?').isDisplayed().catch(() => false)) await tapLowest('~Return home');
    await expect(welcomeScreen.joinAsSurveyor()).toBeDisplayed();
});
