import { browser, expect } from '@wdio/globals';

import { welcomeScreen } from '../screens/welcome.screen';
import {
    beginScreen,
    walkthroughScreen,
    createSurveyScreen,
    saveAdminCodeScreen,
    uploadBoundaryScreen,
    addSurveyorScreen,
    reviewScreen,
    shareCodeScreen,
    adminCodeScreen,
    surveyStatusScreen,
} from '../screens/admin.screen';
import { tap, enterText, readText } from '../support/actions';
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
    await startNewSurvey();
    await enterSurveyDetails(setup.name, setup.postcode);
    if (setup.schedule) await scheduleSurvey(setup.schedule);
    await tap(createSurveyScreen.continue());
    await saveAdminCode();
    await tap(saveAdminCodeScreen.continue());
    await tap(uploadBoundaryScreen.skip());
    await addLeadSurveyor(setup.lead);
    await expect(reviewScreen.heading()).toBeDisplayed();
    await tap(reviewScreen.completeSetup());
    await captureSurveyorCode();
}

/** From the welcome screen, reopens a survey with an admin code. */
export async function openSurveyWithAdminCode(code: string): Promise<void> {
    await tap(welcomeScreen.joinAsAdmin());
    await tap(beginScreen.continueExistingSurvey());
    await enterText(adminCodeScreen.codeInput(), code);
    await tap(adminCodeScreen.continue());
}

export async function openSurveyStatus(): Promise<void> {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    await openSurveyWithAdminCode(state.adminCode);
    await expect(surveyStatusScreen.heading()).toBeDisplayed();
}
