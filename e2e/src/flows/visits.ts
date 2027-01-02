import { expect } from '@wdio/globals';

import {
    addSurveyorScreen,
    createSurveyScreen,
    reviewScreen,
    saveAdminCodeScreen,
    surveyStatusScreen,
    uploadBoundaryScreen,
} from '../screens/admin.screen';
import { welcomeScreen } from '../screens/welcome.screen';
import { enterText, scrollIntoView, tap } from '../support/actions';
import { tapLowest } from '../support/device';
import { byText } from '../support/selectors';
import { state, type Visit } from '../support/world';
import { captureSurveyorCode, openSurveyWithAdminCode, saveAdminCode } from './admin';

export const siteLabel = () => `${state.surveyName} - ${state.postcode}`;

export function visit(which: 'first' | 'second'): Visit {
    const found = state.visits?.[which];
    if (!found) throw new Error(`The scenario has no ${which} visit`);
    return found;
}

export async function openVisitWithCode(which: 'first' | 'second'): Promise<void> {
    await openSurveyWithAdminCode(visit(which).adminCode);
    await expect(surveyStatusScreen.heading()).toBeDisplayed();
}

/** From the survey status, opens the form for another visit. */
export async function startVisit(): Promise<void> {
    await scrollIntoView(surveyStatusScreen.addVisit());
    await tap(surveyStatusScreen.addVisit());
    await expect(createSurveyScreen.visitHeading()).toBeDisplayed();
}

/** From the visit form, creates the visit and ends on the boundary screen. */
export async function createVisit(): Promise<void> {
    await scrollIntoView(createSurveyScreen.continue());
    await tap(createSurveyScreen.continue());
    await saveAdminCode();
    await tap(saveAdminCodeScreen.continue());
    await expect(uploadBoundaryScreen.heading()).toBeDisplayed();
}

export async function keepBoundary(): Promise<void> {
    await expect(uploadBoundaryScreen.chooseAgain()).toBeDisplayed();
    await tap(uploadBoundaryScreen.continue());
    await expect(addSurveyorScreen.leadNameInput()).toBeDisplayed();
}

/** From the surveyors screen, continues to the end of setup and records the new visit. */
export async function finishVisit({ removeUnnamed = false } = {}): Promise<void> {
    await scrollIntoView(addSurveyorScreen.continue());
    await tap(addSurveyorScreen.continue());
    if (removeUnnamed) await tap(addSurveyorScreen.removeUnnamed());
    await expect(reviewScreen.heading()).toBeDisplayed();
    await tap(reviewScreen.completeSetup());
    await captureSurveyorCode();
    state.visits = {
        first: visit('first'),
        second: { adminCode: state.adminCode!, surveyCode: state.surveyCode!, label: 'No date yet' },
    };
}

/** From the welcome screen, adds an undated visit to the first one, led by `lead`. */
export async function addVisitLedBy(lead: string): Promise<void> {
    await openVisitWithCode('first');
    await startVisit();
    await createVisit();
    if (state.hasBoundary) await keepBoundary();
    else await tap(uploadBoundaryScreen.skip());
    await enterText(addSurveyorScreen.leadNameInput(), lead);
    state.lead = lead;
    await finishVisit({ removeUnnamed: state.hasBoundary });
}

export async function returnHomeAsAdmin(): Promise<void> {
    await tapLowest('~Return home');
    await expect(byText('Return home?')).toBeDisplayed();
    await tapLowest('~Return home');
    await expect(welcomeScreen.joinAsAdmin()).toBeDisplayed();
}

export const openRecents = () => tap(welcomeScreen.recentSurveys());

/** In the recent surveys, with the site's group open, opens a visit. */
export async function openVisitFromGroup(which: 'first' | 'second'): Promise<void> {
    await tap(welcomeScreen.openRecentSurvey(`${siteLabel()}, ${visit(which).label}`));
}
