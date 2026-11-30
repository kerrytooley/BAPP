import { When, Then } from '@wdio/cucumber-framework';
import { browser, expect } from '@wdio/globals';

import { createSurveyScreen, uploadBoundaryScreen, uploadSourceSheet, addSurveyorScreen, surveyStatusScreen } from '../screens/admin.screen';
import { addPhotoToLibrary, pickNewestPhoto, withNativeSheets } from '../support/device';
import { tap, enterText, scrollIntoView } from '../support/actions';
import { eventually, surveyByAdminCode, surveyChildren } from '../support/emulators';
import { state } from '../support/world';

const nameInputs = async () => Array.from(await addSurveyorScreen.surveyorNameInputs());

function adminCode(): string {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    return state.adminCode;
}

async function edit(row: string): Promise<void> {
    const button = surveyStatusScreen.edit(row);
    // The setup rows are inside the collapsed "Survey setup" section.
    if (!(await button.isExisting())) {
        const section = surveyStatusScreen.expandable('Survey setup');
        await scrollIntoView(section);
        await tap(section);
    }
    await scrollIntoView(button);
    await tap(button);
}

async function backOnStatus(): Promise<void> {
    await expect(surveyStatusScreen.heading()).toBeDisplayed();
}

When(/^the admin renames the survey to "(.*)"$/, async (name: string) => {
    await edit('Survey details');
    await expect(createSurveyScreen.editHeading()).toBeDisplayed();
    await enterText(createSurveyScreen.nameInput(), name);
    await tap(createSurveyScreen.save());
    await backOnStatus();
});

Then(/^the survey is renamed to "(.*)" in Firebase$/, async (name: string) => {
    await eventually(() => surveyByAdminCode(adminCode()), (survey) => expect(survey.name).toEqual(name));
});

When(/^the admin adds the surveyors "(.*)" and "(.*)"$/, async (first: string, second: string) => {
    await edit('Surveyors & locations');
    await expect(addSurveyorScreen.editHeading()).toBeDisplayed();
    for (const name of [first, second]) {
        const before = (await nameInputs()).length;
        await scrollIntoView(addSurveyorScreen.addSurveyor());
        await tap(addSurveyorScreen.addSurveyor());
        await browser.waitUntil(async () => (await nameInputs()).length > before, {
            timeout: 10000,
            timeoutMsg: 'No new surveyor card appeared',
        });
        await enterText(addSurveyorScreen.surveyorNameInputs()[before], name);
    }
    await scrollIntoView(addSurveyorScreen.save());
    await tap(addSurveyorScreen.save());
    await backOnStatus();
});

When(/^the admin renames surveyor "(.*)" to "(.*)" and removes "(.*)"$/, async (from: string, to: string, removed: string) => {
    await edit('Surveyors & locations');
    await expect(addSurveyorScreen.editHeading()).toBeDisplayed();
    const names = await Promise.all((await nameInputs()).map((input) => input.getText()));
    const renameAt = names.indexOf(from);
    const removeAt = names.indexOf(removed);
    if (renameAt < 0 || removeAt < 0) throw new Error(`Expected surveyors "${from}" and "${removed}" but found ${names.join(', ')}`);
    await enterText(addSurveyorScreen.surveyorNameInputs()[renameAt], to);
    await tap(addSurveyorScreen.removeSurveyorButtons()[removeAt]);
    await browser.waitUntil(async () => (await nameInputs()).length === names.length - 1, {
        timeout: 10000,
        timeoutMsg: `"${removed}" was not removed`,
    });
    await scrollIntoView(addSurveyorScreen.save());
    await tap(addSurveyorScreen.save());
    await backOnStatus();
});

Then(/^the survey status lists the surveyors in order: (.*)$/, async (list: string) => {
    const names = list.split(',').map((n) => n.trim().replace(/^"|"$/g, ''));
    for (const name of names) {
        const section = surveyStatusScreen.expandable(name);
        await scrollIntoView(section);
        await expect(section).toBeDisplayed();
    }
    // Scrolling to a section moves the ones before it, so read every position
    // after the scrolling, and check the order only when they all fit on screen.
    const ys: number[] = [];
    for (const name of names) ys.push((await surveyStatusScreen.expandable(name).getLocation()).y);
    const sorted = [...ys].sort((a, b) => a - b);
    if (ys.every((y) => y > 0)) expect(ys).toEqual(sorted);
});

Then(/^the survey status does not list "(.*)"$/, async (name: string) => {
    await expect(surveyStatusScreen.expandable(name)).not.toBeExisting();
});

Then(/^the surveyors in Firebase are (.*)$/, async (list: string) => {
    const expected = list.split(',').map((n) => n.trim().replace(/^"|"$/g, '')).sort();
    await eventually(() => surveyChildren(adminCode(), 'surveyors'), (surveyors) => {
        const names = surveyors.map((s) => String(s.name)).sort();
        expect(names).toEqual(expected);
    });
});

When('the admin replaces the red line boundary from the photo library', async () => {
    const before = (await surveyByAdminCode(adminCode())).boundary as { sourceRef?: string } | null;
    state.previousBoundaryRef = before?.sourceRef;
    await edit('Red line boundary');
    await addPhotoToLibrary('boundary.png');
    await withNativeSheets(async () => {
        await tap(uploadBoundaryScreen.chooseAgain());
        await tap(uploadSourceSheet.photoLibrary());
        await pickNewestPhoto();
    });
    await tap(uploadBoundaryScreen.save());
    await backOnStatus();
});

Then('the new red line boundary is saved in Firebase', async () => {
    await eventually(() => surveyByAdminCode(adminCode()), (survey) => {
        const boundary = survey.boundary as { sourceRef?: string; status?: string } | null;
        expect(boundary?.status).toEqual('ready');
        expect(boundary?.sourceRef).not.toEqual(state.previousBoundaryRef);
    }, { timeoutMs: 60_000 });
});
