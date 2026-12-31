import { Given, When, Then } from '@wdio/cucumber-framework';
import { browser, expect } from '@wdio/globals';

import { createSurveyScreen, siteMapScreen, surveyStatusScreen } from '../screens/admin.screen';
import { editSurveySection } from '../flows/admin';
import { enterText, panMap, scrollIntoView, tap, tapWhenEnabled, zoomIntoMap } from '../support/actions';
import { eventually, surveyByAdminCode } from '../support/emulators';
import { pickDateYearsAhead } from '../support/pickers';
import { centreOf } from '../support/postcodes';
import { seedSurvey } from '../support/seed';
import { state } from '../support/world';

interface Point { latitude: number; longitude: number }

const MAX_ZOOMS = 15;

async function savedPin(check: (pin: Point | null) => void): Promise<void> {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    const code = state.adminCode;
    await eventually(() => surveyByAdminCode(code), (survey) => check(survey.sitePin as Point | null), { timeoutMs: 60_000 });
}

/** Moved, but still in the same few streets: a drag's exact length varies by device. */
function expectNearby(pin: Point | null, from: Point): void {
    expect(pin).not.toBeNull();
    const moved = Math.hypot(pin!.latitude - from.latitude, pin!.longitude - from.longitude);
    expect(moved).toBeGreaterThan(0.0001);
    expect(moved).toBeLessThan(0.02);
}

async function moveAndUse(): Promise<void> {
    await siteMapScreen.map().waitForDisplayed();
    // A drag made while the map is still loading can be lost, so drag until it counts.
    await browser.waitUntil(
        async () => {
            await panMap(siteMapScreen.map(), 0.2, 0.15);
            await browser.pause(1000);
            return siteMapScreen.useLocation().isEnabled();
        },
        { timeout: 30000, interval: 500, timeoutMsg: 'Moving the map never allowed the location to be used' },
    );
    await tap(siteMapScreen.useLocation());
    await expect(createSurveyScreen.siteMarked()).toBeDisplayed();
}

Given(
    /^the survey "(.*)" with its site marked at "(.*)" has been set up$/,
    async (name: string, postcode: string) => {
        await seedSurvey({ name, postcode, lead: 'Alice', sitePin: centreOf(postcode) });
    },
);

When(/^enters the survey name "(.*)" without a postcode$/, async (name: string) => {
    await enterText(createSurveyScreen.nameInput(), name);
});

When('marks the site on the map', async () => {
    await tap(createSurveyScreen.markSite());
    await moveAndUse();
});

When('finds the site by zooming in on the map', async () => {
    await tap(createSurveyScreen.markSite());
    await siteMapScreen.map().waitForDisplayed();
    await browser.pause(2000);
    await panMap(siteMapScreen.map(), 0.1, 0);
    for (let zoom = 0; zoom < MAX_ZOOMS && !(await siteMapScreen.useLocation().isEnabled()); zoom++) {
        await zoomIntoMap(siteMapScreen.map());
        await browser.pause(700);
    }
    await tapWhenEnabled(siteMapScreen.useLocation());
    await expect(createSurveyScreen.siteMarked()).toBeDisplayed();
});

Then(/^the pin's postcode "(.*)" is offered, and "(.*)" is kept$/, async (offered: string, kept: string) => {
    await expect(createSurveyScreen.usePostcode(offered)).toBeDisplayed();
    await expect(createSurveyScreen.postcodeInput()).toHaveText(kept);
});

Then(/^the postcode is filled in as "(.*)"$/, async (postcode: string) => {
    await expect(createSurveyScreen.postcodeInput()).toHaveText(postcode);
});

When('picks a survey date a year from today', async () => {
    await pickDateYearsAhead(createSurveyScreen.dateField, 1);
});

Then('the times for a dusk survey are calculated for the marked site', async () => {
    await scrollIntoView(createSurveyScreen.dusk());
    await tap(createSurveyScreen.dusk());
    await scrollIntoView(createSurveyScreen.calculatedForSite());
});

When('the admin moves the site pin', async () => {
    await editSurveySection('Survey details');
    await tap(createSurveyScreen.changeSitePin());
    await moveAndUse();
    await tap(createSurveyScreen.save());
    await expect(surveyStatusScreen.heading()).toBeDisplayed();
});

Then(/^the site pin is saved near "(.*)" in Firebase$/, (postcode: string) =>
    savedPin((pin) => expectNearby(pin, centreOf(postcode))));

Then('a site pin is saved in Firebase', () => savedPin((pin) => expect(pin).not.toBeNull()));

Then('no site pin is saved in Firebase', () => savedPin((pin) => expect(pin).toBeNull()));
