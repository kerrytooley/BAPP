import { Given, Then, When } from '@wdio/cucumber-framework';
import { browser, expect } from '@wdio/globals';

import { addSurveyorScreen, createSurveyScreen, surveyStatusScreen, uploadBoundaryScreen, shareCodeScreen } from '../screens/admin.screen';
import { codeConfirmationScreen, welcomeBackScreen } from '../screens/surveyor.screen';
import { welcomeScreen } from '../screens/welcome.screen';
import { pinLocation, scheduleSurvey } from '../flows/admin';
import { joinAsLead, returnHome } from '../flows/surveyor';
import {
    addVisitLedBy,
    createVisit,
    finishVisit,
    keepBoundary,
    openRecents,
    openVisitFromGroup,
    openVisitWithCode,
    returnHomeAsAdmin,
    siteLabel,
    startVisit,
    visit,
} from '../flows/visits';
import { enterText, readText, scrollIntoView, tap, tapWhenEnabled } from '../support/actions';
import { eventually, storageObjects, surveyByAdminCode, surveyChildren } from '../support/emulators';
import { blockMedia } from '../support/network';
import { listIds } from '../support/owner-writes';
import { seedSurvey, type SeededSurveySetup } from '../support/seed';
import { byId, byText } from '../support/selectors';
import { state } from '../support/world';

type Position = { x: number; y: number };

const nameInputs = async () => Array.from(await addSurveyorScreen.surveyorNameInputs());

/** Each surveyor's name and position, in a stable order. */
async function teamOf(adminCode: string): Promise<{ name: string; isLead: boolean; position: Position | null }[]> {
    const [surveyors, locations] = await Promise.all([surveyChildren(adminCode, 'surveyors'), surveyChildren(adminCode, 'locations')]);
    return surveyors
        .map((s) => ({
            name: String(s.name),
            isLead: s.isLead === true,
            position: (locations.find((l) => l.id === s.locationId)?.boundaryPosition as Position | undefined) ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

/** Seeds a visit at `start` (or undated), adding it to the scenario's visits. */
async function seedVisit(setup: Omit<SeededSurveySetup, 'schedule'>, start?: string) {
    const seeded = await seedSurvey({ ...setup, ...(start && { schedule: { start, sunset: '20:30', end: '23:00' } }) });
    const entry = {
        adminCode: seeded.adminCode,
        surveyCode: seeded.surveyorCode,
        label: start ? `${state.surveyDate}, ${start}` : 'No date yet',
    };
    state.visits = state.visits ? { first: state.visits.first, second: entry } : { first: entry };
    return seeded;
}

Given(
    /^the site "([^"]*)" in "([^"]*)" has a visit by (.*), positioned on its red line boundary$/,
    async (name: string, postcode: string, names: string) => {
        const [lead, ...team] = [...names.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
        await seedVisit({ name, postcode, lead, team, boundary: true }, '20:00');
    },
);

Given(/^the site "([^"]*)" in "([^"]*)" has a visit starting at "([^"]*)"$/, async (name: string, postcode: string, start: string) => {
    await seedVisit({ name, postcode, lead: 'Alice' }, start);
});

Given(
    /^the site "([^"]*)" in "([^"]*)" has visits starting at "([^"]*)" and "([^"]*)"$/,
    async (name: string, postcode: string, first: string, second: string) => {
        const { projectId } = await seedVisit({ name, postcode, lead: 'Alice' }, first);
        await seedVisit({ name, postcode, lead: 'Dana', projectId }, second);
    },
);

// Adds a whole visit in one step. On Android each tap can wait 10s for the app to
// go idle, which doesn't fit in the default 120s.
Given(/^the admin has added another visit led by "(.*)"$/, { timeout: 300_000 }, addVisitLedBy);

When('the admin opens the first visit and starts another', async () => {
    await openVisitWithCode('first');
    await startVisit();
});

Then("the visit form has the site's name and postcode, but no date", async () => {
    expect(await readText(createSurveyScreen.nameInput())).toEqual(state.surveyName);
    expect(await readText(createSurveyScreen.postcodeInput())).toEqual(state.postcode);
    await expect(byText(state.surveyDate!)).not.toBeExisting();
});

When(
    /^the admin schedules the visit a year from today starting at "([^"]*)" with sunset at "([^"]*)" and ending at "([^"]*)"$/,
    (start: string, sunset: string, end: string) => scheduleSurvey({ start, sunset, end }),
);

Given('the signal is too weak to download the boundary', blockMedia);

When('the admin creates the visit', createVisit);

When('the admin creates the visit and keeps the earlier boundary', async () => {
    await createVisit();
    await keepBoundary();
});

Then('every surveyor position is copied without a name', async () => {
    const first = await teamOf(visit('first').adminCode);
    await eventually(() => teamOf(state.adminCode!), (team) => {
        expect(team.map((s) => s.name)).toEqual(first.map(() => ''));
        const positions = (list: typeof team) => list.map((s) => JSON.stringify([s.isLead, s.position?.x, s.position?.y])).sort();
        expect(positions(team)).toEqual(positions(first));
    });
});

When(/^the admin names the surveyors "([^"]*)" and "([^"]*)" and finishes setting up the visit$/, async (lead: string, second: string) => {
    await enterText(addSurveyorScreen.leadNameInput(), lead);
    await enterText(addSurveyorScreen.surveyorNameInputs()[0], second);
    await finishVisit();
});

Then('the new visit has its own codes and belongs to the same site in Firebase', async () => {
    const [first, second] = [visit('first'), visit('second')];
    expect(new Set([first.adminCode, first.surveyCode, second.adminCode, second.surveyCode]).size).toEqual(4);
    const earlier = await surveyByAdminCode(first.adminCode);
    await eventually(() => surveyByAdminCode(second.adminCode), (added) => {
        expect(added.id).not.toEqual(earlier.id);
        expect(added.projectId).toEqual(earlier.projectId);
        expect(added.name).toEqual(earlier.name);
        expect(added.postcode).toEqual(earlier.postcode);
    });
});

Then('the new visit has its own copy of the boundary in Firebase Storage', async () => {
    const added = await surveyByAdminCode(visit('second').adminCode);
    const { sourceRef } = added.boundary as { sourceRef: string };
    expect(sourceRef.startsWith(`surveys/${added.id}/`)).toBe(true);
    await eventually(() => storageObjects(`surveys/${added.id}/boundary/`), (objects) => {
        expect(objects.map((o) => o.name)).toContain(sourceRef);
    }, { timeoutMs: 60_000 });
});

When(/^the admin names the lead "(.*)" and moves their position$/, async (lead: string) => {
    await enterText(addSurveyorScreen.leadNameInput(), lead);
    await pinLocation(addSurveyorScreen.editLocation(), 0.25, 0.4);
});

When(/^the admin adds the surveyor "(.*)" to the visit$/, async (name: string) => {
    const before = (await nameInputs()).length;
    await scrollIntoView(addSurveyorScreen.addSurveyor());
    await tap(addSurveyorScreen.addSurveyor());
    // Android only lists the cards on screen, so there the count can't show the
    // new one. It's always the last card, just above the button.
    if (driver.isIOS) {
        await browser.waitUntil(async () => (await nameInputs()).length > before, { timeoutMsg: 'No new surveyor card appeared' });
    } else {
        await browser.pause(1000);
    }
    await scrollIntoView(addSurveyorScreen.addSurveyor());
    const added = addSurveyorScreen.surveyorNameInputs()[(await nameInputs()).length - 1];
    await scrollIntoView(added, 'down');
    await enterText(added, name);
});

When('the admin continues and removes the positions nobody is coming for', () => finishVisit({ removeUnnamed: true }));

Then(/^the new visit's surveyors in Firebase are "([^"]*)" and "([^"]*)"$/, async (lead: string, second: string) => {
    await eventually(() => listIds('surveys'), (ids) => expect(ids).toHaveLength(2), { timeoutMs: 60_000 });
    await eventually(() => teamOf(visit('second').adminCode), (team) => {
        expect(team.map((s) => s.name)).toEqual([lead, second]);
    }, { timeoutMs: 60_000 });
});

Then("only the lead's position is left on the new visit, and it has moved", async () => {
    await eventually(() => surveyChildren(visit('second').adminCode, 'locations'), (locations) => expect(locations).toHaveLength(1));
    const lead = (await teamOf(visit('second').adminCode)).find((s) => s.isLead);
    expect(lead?.position).toBeTruthy();
    expect(lead?.position?.x).not.toEqual(0.5);
});

Then("the first visit's surveyors and positions haven't changed", async () => {
    expect(await teamOf(visit('first').adminCode)).toEqual([
        { name: 'Alice', isLead: true, position: { x: 0.5, y: 0.5 } },
        { name: 'Bob', isLead: false, position: { x: 0.625, y: 0.5 } },
        { name: 'Carol', isLead: false, position: { x: 0.75, y: 0.5 } },
    ]);
});

Then(/^the lead surveyor "(.*)" can join the new visit with its code$/, async (lead: string) => {
    expect(state.surveyCode).toEqual(visit('second').surveyCode);
    // The first visit's lead has another name, so only the new visit lists this one.
    await joinAsLead(lead);
});

When('the admin goes back without creating the visit', async () => {
    await tap(byId('Go back'));
    await expect(surveyStatusScreen.heading()).toBeDisplayed();
});

When('the admin goes back to the visit they came from', async () => {
    await tap(byId('Go back'));
    await expect(surveyStatusScreen.heading()).toBeDisplayed();
});

Then('there is still only one visit in Firebase', async () => {
    expect(await listIds('surveys')).toHaveLength(1);
});

Then("the admin is asked for the boundary, as it couldn't be copied", async () => {
    await expect(uploadBoundaryScreen.notCopied()).toBeDisplayed();
    await expect(uploadBoundaryScreen.chooseAgain()).not.toBeExisting();
});

When(/^the admin skips the boundary and names the lead "(.*)"$/, async (lead: string) => {
    await tap(uploadBoundaryScreen.skip());
    await enterText(addSurveyorScreen.leadNameInput(), lead);
    await finishVisit();
});

Then(/^the new visit led by "(.*)" is saved in Firebase$/, async (lead: string) => {
    await eventually(() => listIds('surveys'), (ids) => expect(ids).toHaveLength(2), { timeoutMs: 60_000 });
    await eventually(() => teamOf(visit('second').adminCode), (team) => {
        expect(team).toEqual([{ name: lead, isLead: true, position: null }]);
    }, { timeoutMs: 60_000 });
});

When('the admin returns home and opens the recent surveys', async () => {
    const share = shareCodeScreen.returnHome();
    if (await share.isDisplayed().catch(() => false)) await tap(share);
    else await returnHomeAsAdmin();
    await openRecents();
});

Then('both visits are grouped under the site', async () => {
    const group = welcomeScreen.visitGroup(siteLabel(), 2);
    await tap(group);
    for (const which of ['first', 'second'] as const) {
        await expect(welcomeScreen.openRecentSurvey(`${siteLabel()}, ${visit(which).label}`)).toBeDisplayed();
    }
});

When(/^the (?:admin|surveyor) opens the (first|second) visit from the group$/, openVisitFromGroup);

async function expectVisitStatus(which: 'first' | 'second'): Promise<void> {
    const code = surveyStatusScreen.surveyorCode(visit(which).surveyCode);
    await scrollIntoView(code);
    await expect(code).toBeDisplayed();
}

Then(/^the admin sees the (first|second) visit$/, expectVisitStatus);

const openFromCard = (which: 'first' | 'second') =>
    surveyStatusScreen.openVisit(`${siteLabel()}, ${visit(which).label}`);

When(/^the admin switches to the (first|second) visit from the Visits card$/, async (which: 'first' | 'second') => {
    // The step before scrolled down to the code, below the Visits card.
    await scrollIntoView(openFromCard(which), 'down');
    await tap(openFromCard(which));
});

When("another admin enters the second visit's code", () => openVisitWithCode('second'));

Then('only the second visit is listed on the Visits card', async () => {
    await scrollIntoView(surveyStatusScreen.addVisit());
    await expect(byText('This visit')).toBeDisplayed();
    await expect(openFromCard('first')).not.toBeExisting();
});

When("the admin returns home and enters the first visit's code", async () => {
    await returnHomeAsAdmin();
    await openVisitWithCode('first');
});

Then('the second visit is also listed on the Visits card', async () => {
    await scrollIntoView(openFromCard('second'));
    await expect(openFromCard('second')).toBeDisplayed();
});

When(/^a surveyor joins the first visit as "(.*)" and the second as "(.*)"$/, async (first: string, second: string) => {
    for (const [which, lead] of [['first', first], ['second', second]] as const) {
        state.surveyCode = visit(which).surveyCode;
        await joinAsLead(lead);
        await returnHome();
    }
});

When('the surveyor opens the recent surveys', openRecents);

Then(/^the surveyor is back on the first visit as "(.*)"$/, async (name: string) => {
    await expect(codeConfirmationScreen.heading()).toBeDisplayed();
    await tapWhenEnabled(codeConfirmationScreen.continue());
    await expect(welcomeBackScreen.heading()).toBeDisplayed();
    await expect(byText(`Welcome back ${name}`)).toBeDisplayed();
});
