import { Given, When, Then, DataTable } from '@wdio/cucumber-framework';
import { driver, expect } from '@wdio/globals';

import { adminCodeScreen, surveyStatusScreen } from '../screens/admin.screen';
import { surveyScreen } from '../screens/surveyor.screen';
import { setUpSurvey, openSurveyStatus, openSurveyWithAdminCode } from '../flows/admin';
import { joinAsLeadAndCompleteSetup } from '../flows/surveyor';
import { tap, enterText, readText, scrollIntoView, retryUntilDisplayed } from '../support/actions';
import { state } from '../support/world';

Given(
    /^an admin has set up the survey "([^"]*)" in "([^"]*)" with lead surveyor "([^"]*)", scheduled a year from today starting at "([^"]*)" with sunset at "([^"]*)" and ending at "([^"]*)"$/,
    // The whole setup runs in one step; typing three times into Android's
    // time dialog alone takes over a minute.
    { timeout: 240000 },
    (name: string, postcode: string, lead: string, start: string, sunset: string, end: string) =>
        setUpSurvey({ name, postcode, lead, schedule: { start, sunset, end } }),
);

Given(
    /^the lead surveyor "(.*)" has joined, entered the start weather and skipped the photos and equipment$/,
    async (lead: string) => {
        await joinAsLeadAndCompleteSetup(lead);
        await tap(surveyScreen.returnHome());
    },
);

When('the admin reopens the survey with their admin code', openSurveyStatus);

When('the admin enters their admin code', async () => {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    await openSurveyWithAdminCode(state.adminCode);
});

When(/^the admin tries to reopen a survey with the admin code "(.*)"$/, openSurveyWithAdminCode);

Then(/^the admin sees "Survey not found"$/, async () => {
    await expect(adminCodeScreen.notFound()).toBeDisplayed();
});

Then(/^the admin sees "Couldn't load the survey"$/, async () => {
    await expect(adminCodeScreen.connectionError()).toBeDisplayed();
    await expect(adminCodeScreen.notFound()).not.toBeDisplayed();
});

When('the admin dismisses the message and tries again', () =>
    retryUntilDisplayed(async () => {
        const dismiss = adminCodeScreen.dismissError();
        if (await dismiss.isDisplayed().catch(() => false)) await tap(dismiss);
        // Android refocuses the code box when the alert closes, reopening the
        // keyboard over Continue; a tap aimed at Continue can then land on a
        // keyboard suggestion and replace the code. Re-entering the code
        // submits the field, which closes the keyboard again.
        if (driver.isAndroid && state.adminCode) await enterText(adminCodeScreen.codeInput(), state.adminCode);
        await tap(adminCodeScreen.continue());
    }, surveyStatusScreen.heading),
);

Then(/^the survey status shows the survey "(.*)"$/, async (title: string) => {
    await scrollIntoView(surveyStatusScreen.text(title), 'down');
    await expect(surveyStatusScreen.text(title)).toBeDisplayed();
});

Then('the survey status shows the scheduled date', async () => {
    if (!state.surveyDate) throw new Error('No survey date was captured when scheduling');
    expect((await readText(surveyStatusScreen.valueOf('Survey date'))).trim()).toEqual(state.surveyDate);
});

Then('the survey status shows:', async (table: DataTable) => {
    for (const [label, value] of table.raw()) {
        const element = surveyStatusScreen.valueOf(label);
        await scrollIntoView(element);
        expect((await readText(element)).trim()).toEqual(value);
    }
});

Then(
    /^the survey status shows "(.*)" with "(.*)"$/,
    async (status: string, progress: string) => {
        await expect(surveyStatusScreen.text(status)).toBeDisplayed();
        await expect(surveyStatusScreen.text(progress)).toBeDisplayed();
    },
);

Then('the survey status shows the shared surveyor code', async () => {
    if (!state.surveyCode) throw new Error('No surveyor code was captured from the admin flow');
    const code = surveyStatusScreen.surveyorCode(state.surveyCode);
    await scrollIntoView(code);
    await expect(code).toBeDisplayed();
});

When(/^the admin expands "(.*)"$/, async (label: string) => {
    const expandable = surveyStatusScreen.expandable(label);
    await scrollIntoView(expandable);
    await tap(expandable);
});
