import { Given, When, Then, DataTable } from '@wdio/cucumber-framework';
import { browser, expect } from '@wdio/globals';

import { surveyScreen, observationScreen, confirmModal, selectSpeciesScreen } from '../screens/surveyor.screen';
import {
    ObservationDetails,
    addObservation,
    drawOverheadFlightPath,
    fillObservation,
    joinAsLeadAndCompleteSetup,
    openSpeciesList,
    reuseOverheadFlightPath,
    saveObservation,
    startObservation,
} from '../flows/surveyor';
import { tap, readText, swipeLeft, scrollIntoView } from '../support/actions';
import { eventually, surveyChildren, SurveyDoc } from '../support/emulators';
import { tapLast } from '../support/device';
import { state } from '../support/world';

function toDetails(table: DataTable): ObservationDetails {
    const details: ObservationDetails = {};
    for (const [field, value] of table.raw()) {
        switch (field) {
            case 'Seen': details.seen = Number(value); break;
            case 'Heard': details.heard = Number(value); break;
            case 'Emergence': details.emergence = value as 'Yes' | 'No'; break;
            case 'Frequency': details.frequency = value; break;
            case 'Direction': details.direction = value; break;
            case 'Notes': details.notes = value; break;
            default: throw new Error(`Unknown observation field "${field}"`);
        }
    }
    return details;
}

async function observations(): Promise<SurveyDoc[]> {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    return surveyChildren(state.adminCode, 'observations');
}

async function observationFor(species: string): Promise<SurveyDoc | undefined> {
    return (await observations()).find((o) => o.species === species);
}

/** Reads a tile's "S (n)" / "H (n)" count. */
async function tileCount(element: ReturnType<typeof surveyScreen.seenCount>): Promise<number> {
    const text = await readText(element);
    const match = /\((\d+)\)/.exec(text);
    if (!match) throw new Error(`Unexpected count text "${text}"`);
    return Number(match[1]);
}

Given(/^the lead surveyor "(.*)" has joined and is on the survey screen$/, (lead: string) =>
    joinAsLeadAndCompleteSetup(lead),
);

When(/^the surveyor adds a "(.*)" observation$/, (species: string) => addObservation(species, { seen: 1 }));

When(/^the surveyor adds a "(.*)" observation with:$/, (species: string, table: DataTable) =>
    addObservation(species, toDetails(table)),
);

When(/^the surveyor starts a "(.*)" observation$/, startObservation);

When(/^enters the frequency "(.*)"$/, (frequency: string) => fillObservation({ frequency }));

When('fills in the observation with:', (table: DataTable) => fillObservation(toDetails(table)));

When('saves the observation', saveObservation);

When(/^the surveyor edits the "(.*)" observation to:$/, async (species: string, table: DataTable) => {
    await tap(surveyScreen.edit(species));
    await expect(observationScreen.title(species)).toBeDisplayed();
    await fillObservation(toDetails(table));
    await saveObservation();
});

When(/^the surveyor taps \+seen on the "(.*)" observation$/, async (species: string) => {
    await tap(surveyScreen.addSeen(species));
});

When('undoes the count change', async () => {
    await tap(surveyScreen.undo());
});

When(/^the surveyor swipes to delete the "(.*)" observation$/, async (species: string) => {
    const tile = surveyScreen.edit(species);
    await swipeLeft(tile);
    await tap(surveyScreen.delete(species));
    await expect(confirmModal.title('Delete observation?')).toBeDisplayed();
    // The modal's confirm button shares its label with the swiped row's.
    await tapLast('~Delete');
});

Then(/^the survey screen shows "(.*)" seen (\d+) and heard (\d+)$/, async (species: string, seen: string, heard: string) => {
    await scrollIntoView(surveyScreen.seenCount(species));
    await browser.waitUntil(async () => (await tileCount(surveyScreen.seenCount(species))) === Number(seen), {
        timeout: 10000,
        timeoutMsg: `${species} seen count did not become ${seen}`,
    });
    expect(await tileCount(surveyScreen.heardCount(species))).toEqual(Number(heard));
});

Then(/^the toast says the seen count was updated to (\d+)$/, async (count: string) => {
    await expect(surveyScreen.toast(`Seen count updated to ${count}.`)).toBeDisplayed();
});

Then(/^the "(.*)" observation is saved in Firebase with:$/, async (species: string, table: DataTable) => {
    const expected = toDetails(table);
    await eventually(() => observationFor(species), (o) => {
        expect(o).toBeDefined();
        if (expected.seen !== undefined) expect(o!.seenCount).toEqual(expected.seen);
        if (expected.heard !== undefined) expect(o!.heardCount).toEqual(expected.heard);
        if (expected.emergence) expect(o!.emergence).toEqual(expected.emergence === 'Yes');
        if (expected.frequency !== undefined) expect(String(o!.frequency)).toEqual(expected.frequency);
        if (expected.direction !== undefined) expect(o!.direction).toEqual(expected.direction);
        if (expected.notes !== undefined) expect(o!.notes).toEqual(expected.notes);
    });
});

Then(/^the "(.*)" observation is no longer shown$/, async (species: string) => {
    await expect(surveyScreen.edit(species)).not.toBeDisplayed();
    await expect(surveyScreen.noObservations()).toBeDisplayed();
});

Then(/^the "(.*)" observation is deleted from Firebase$/, async (species: string) => {
    await eventually(() => observationFor(species), (o) => expect(o).toBeUndefined());
});

Then(/^the error "(.*)" is shown for the frequency$/, async (message: string) => {
    await expect(observationScreen.text(message)).toBeDisplayed();
});

Then('the observation cannot be saved', async () => {
    await scrollIntoView(observationScreen.save());
    await expect(observationScreen.save()).not.toBeEnabled();
});

Then('the observation can be saved', async () => {
    await scrollIntoView(observationScreen.save());
    await expect(observationScreen.save()).toBeEnabled();
});

// Recently used bat types

When('the surveyor opens the bat type list', openSpeciesList);

When(/^picks "(.*)" and saves the observation$/, async (species: string) => {
    await scrollIntoView(selectSpeciesScreen.species(species));
    await tap(selectSpeciesScreen.species(species));
    await expect(observationScreen.title(species)).toBeDisplayed();
    await saveObservation();
});

When(/^picks the recently used "(.*)"$/, async (species: string) => {
    await tap(selectSpeciesScreen.recent(species));
});

Then('no bat types are shown as recently used', async () => {
    await expect(selectSpeciesScreen.recentSection()).not.toBeExisting();
});

Then(/^the recently used bat types are "(.*)"$/, async (list: string) => {
    const expected = list.split(',').map((name) => name.trim());
    await expect(selectSpeciesScreen.recentSection()).toBeDisplayed();
    // Recent bats fill the grid left to right, then top to bottom, most recent first.
    const positions = await Promise.all(expected.map(async (name) => {
        const element = selectSpeciesScreen.recent(name);
        await expect(element).toBeDisplayed();
        const { x, y } = await element.getLocation();
        return { name, x, y };
    }));
    const onScreen = [...positions].sort((a, b) => a.y - b.y || a.x - b.x).map((p) => p.name);
    expect(onScreen).toEqual(expected);
});

Then(/^a new "(.*)" observation is opened$/, async (species: string) => {
    await expect(observationScreen.title(species)).toBeDisplayed();
});

// Flight paths

When('draws an overhead flight path on the red line boundary', drawOverheadFlightPath);

When(/^reuses overhead flight path "(.*)"$/, reuseOverheadFlightPath);

Then(/^the observation shows overhead flight path "(.*)"$/, async (letter: string) => {
    const button = observationScreen.editOverheadFlightPath(letter);
    await scrollIntoView(button);
    await expect(button).toBeDisplayed();
});

type FlightPath = { surface?: string; label?: string; points?: { x: number; y: number }[] };

Then(
    /^the "(.*)" observation is saved in Firebase with overhead flight path "(.*)"$/,
    async (species: string, letter: string) => {
        const observation = await eventually(() => observationFor(species), (o) => {
            expect(((o?.flightPaths ?? []) as FlightPath[]).length).toBeGreaterThan(0);
        });
        const paths = observation!.flightPaths as FlightPath[];
        const overhead = paths.find((p) => p.surface === 'boundary');
        expect(overhead).toBeDefined();
        expect(overhead!.label).toEqual(letter);
        // A drawn stroke, not a single tap.
        expect(overhead!.points!.length).toBeGreaterThan(1);
    },
);

Then(/^the "(.*)" and "(.*)" observations share the same flight path in Firebase$/, async (first: string, second: string) => {
    const pathOf = async (species: string) => {
        const o = await eventually(() => observationFor(species), (doc) => {
            expect(((doc?.flightPaths ?? []) as FlightPath[]).length).toBeGreaterThan(0);
        });
        return (o!.flightPaths as FlightPath[])[0];
    };
    const [a, b] = [await pathOf(first), await pathOf(second)];
    expect(b.label).toEqual(a.label);
    expect(b.points).toEqual(a.points);
});
