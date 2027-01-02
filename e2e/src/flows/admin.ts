import { browser, expect } from '@wdio/globals';
import type { ChainablePromiseElement } from 'webdriverio';

import { welcomeScreen } from '../screens/welcome.screen';
import {
    beginScreen,
    walkthroughScreen,
    createSurveyScreen,
    saveAdminCodeScreen,
    uploadBoundaryScreen,
    uploadSourceSheet,
    addSurveyorScreen,
    locationSheet,
    reviewScreen,
    shareCodeScreen,
    adminCodeScreen,
    surveyStatusScreen,
    termsCheckbox,
} from '../screens/admin.screen';
import { tap, enterText, readText, scrollIntoView, tapWithin } from '../support/actions';
import { byLabelPrefix } from '../support/selectors';
import { addPhotoToLibrary, pickNewestPhoto, withNativeSheets } from '../support/device';
import { pickDateYearsAhead, pickTime } from '../support/pickers';
import { state } from '../support/world';

const CODE_PATTERN = /^[a-z0-9]{6}$/;

export interface SurveySchedule {
    start: string;
    sunset: string;
    end: string;
}

export interface SurveySetup {
    name: string;
    postcode: string;
    lead: string;
    schedule?: SurveySchedule;
    /** Upload the fixture red line boundary from the photo library and pin the lead on it. */
    boundary?: boolean;
}

/**
 * Taps Continue the way a user would: if the app asks for the terms first (once
 * per phone, scrolled into view with an "Agree to the terms…" message), ticks
 * them and taps Continue again.
 */
export async function continueAgreeingToTerms(continueButton: () => ChainablePromiseElement): Promise<void> {
    await tap(continueButton());
    const asked = await byLabelPrefix('Agree to the terms').waitForDisplayed({ timeout: 3000 }).then(() => true, () => false);
    if (!asked) return;
    await tap(termsCheckbox());
    await tap(continueButton());
}

export async function startNewSurvey(): Promise<void> {
    await tap(welcomeScreen.joinAsAdmin());
    await tap(beginScreen.beginNewSurvey());
    await tap(walkthroughScreen.getStarted());
}

export async function enterSurveyDetails(name: string, postcode: string): Promise<void> {
    await enterText(createSurveyScreen.nameInput(), name);
    await enterText(createSurveyScreen.postcodeInput(), postcode);
}

/** Schedules the survey a year from today, so the start is never in the past. */
export async function scheduleSurvey({ start, sunset, end }: SurveySchedule): Promise<void> {
    state.surveyDate = await pickDateYearsAhead(createSurveyScreen.dateField, 1);
    expect(await pickTime(createSurveyScreen.startTimeField, start)).toEqual(start);
    expect(await pickTime(createSurveyScreen.sunsetTimeField, sunset)).toEqual(sunset);
    expect(await pickTime(createSurveyScreen.endTimeField, end)).toEqual(end);
}

/** On the upload screen, picks the fixture red line boundary from the photo library. */
export async function uploadBoundaryFromLibrary(): Promise<void> {
    await addPhotoToLibrary('boundary.png');
    await withNativeSheets(async () => {
        await tap(uploadBoundaryScreen.upload());
        await tap(uploadSourceSheet.photoLibrary());
        await pickNewestPhoto();
    });
    await expect(uploadBoundaryScreen.chooseAgain()).toBeDisplayed();
}

/** Opens the location sheet with `opener`, drops a pin at the given point on the boundary and saves it. */
export async function pinLocation(opener: ChainablePromiseElement, fx = 0.5, fy = 0.5): Promise<void> {
    await tap(opener);
    const layer = locationSheet.pinLayer();
    await layer.waitForDisplayed({ timeout: 20000 });
    // The sheet is still sliding up when the layer first appears, and a tap
    // during the animation drops no pin. A surveyor who already has a pin has
    // Save enabled from the start, so wait for the sheet to stop as well as
    // tapping until Save is enabled.
    let lastY = NaN;
    await browser.waitUntil(async () => {
        const y = await layer.getLocation('y');
        const stopped = y === lastY;
        lastY = y;
        return stopped;
    }, { timeout: 15000, interval: 300, timeoutMsg: 'The location sheet never stopped moving' });
    await browser.waitUntil(
        async () => {
            await tapWithin(layer, fx, fy);
            await browser.pause(500);
            return locationSheet.save().isEnabled();
        },
        { timeout: 15000, interval: 500, timeoutMsg: 'No pin was dropped on the boundary' },
    );
    await tap(locationSheet.save());
}

export async function saveAdminCode(): Promise<void> {
    await expect(saveAdminCodeScreen.heading()).toBeDisplayed();
    // The code shows once the survey has loaded from the device. Offline, that
    // waits for Firestore to decide it has no connection.
    let code = '';
    const started = Date.now();
    await browser.waitUntil(async () => CODE_PATTERN.test((code = await readText(saveAdminCodeScreen.code()))), {
        timeoutMsg: `The admin code didn't appear (last read "${code}")`,
    });
    const waitedMs = Date.now() - started;
    if (waitedMs > 2000) console.log(`[e2e] The admin code took ${(waitedMs / 1000).toFixed(1)}s to appear`);
    state.adminCode = code;
}

export async function addLeadSurveyor(name: string): Promise<void> {
    await enterText(addSurveyorScreen.leadNameInput(), name);
    await tap(addSurveyorScreen.continue());
}

export async function captureSurveyorCode(): Promise<void> {
    const code = await readText(shareCodeScreen.code());
    expect(code).toMatch(CODE_PATTERN);
    state.surveyCode = code;
}

/** Runs the whole admin setup and leaves the app on the share-code screen. */
export async function setUpSurvey(setup: SurveySetup): Promise<void> {
    Object.assign(state, { surveyName: setup.name, postcode: setup.postcode, lead: setup.lead, hasBoundary: !!setup.boundary });
    await startNewSurvey();
    await enterSurveyDetails(setup.name, setup.postcode);
    if (setup.schedule) await scheduleSurvey(setup.schedule);
    await continueAgreeingToTerms(createSurveyScreen.continue);
    await saveAdminCode();
    await tap(saveAdminCodeScreen.continue());
    if (setup.boundary) {
        await uploadBoundaryFromLibrary();
        await tap(uploadBoundaryScreen.continue());
        await enterText(addSurveyorScreen.leadNameInput(), setup.lead);
        await pinLocation(addSurveyorScreen.addLocation());
        await expect(addSurveyorScreen.editLocation()).toBeDisplayed();
        await tap(addSurveyorScreen.continue());
    } else {
        await tap(uploadBoundaryScreen.skip());
        await addLeadSurveyor(setup.lead);
    }
    await expect(reviewScreen.heading()).toBeDisplayed();
    await tap(reviewScreen.completeSetup());
    await captureSurveyorCode();
}

/** From the welcome screen, reopens a survey with an admin code. */
export async function openSurveyWithAdminCode(code: string): Promise<void> {
    await tap(welcomeScreen.joinAsAdmin());
    await tap(beginScreen.continueExistingSurvey());
    await enterText(adminCodeScreen.codeInput(), code);
    await continueAgreeingToTerms(adminCodeScreen.continue);
}

export async function openSurveyStatus(): Promise<void> {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    await openSurveyWithAdminCode(state.adminCode);
    await expect(surveyStatusScreen.heading()).toBeDisplayed();
}

/** From the survey status, opens a setup row's edit screen. */
export async function editSurveySection(row: string): Promise<void> {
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
