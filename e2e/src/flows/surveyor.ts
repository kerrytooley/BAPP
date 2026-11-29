import { expect } from '@wdio/globals';

import { welcomeScreen } from '../screens/welcome.screen';
import {
    inputCodeScreen,
    codeConfirmationScreen,
    selectSurveyorScreen,
    confirmSurveyorDetailsScreen,
    weatherConditionsScreen,
    capturePhotoScreen,
    equipmentDetailsScreen,
    setupCompleteScreen,
    surveyScreen,
} from '../screens/surveyor.screen';
import { tap, enterText } from '../support/actions';
import { state } from '../support/world';

/** On the input-code screen, enters a surveyor code and continues. */
export async function enterSurveyorCode(code: string): Promise<void> {
    await enterText(inputCodeScreen.codeInput(), code);
    await tap(inputCodeScreen.continue());
}

export async function enterSharedSurveyorCode(): Promise<void> {
    if (!state.surveyCode) throw new Error('No surveyor code was captured from the admin flow');
    await enterSurveyorCode(state.surveyCode);
}

export async function enterStartWeather(temperature: string, rain: 'Wet' | 'Dry'): Promise<void> {
    await enterText(weatherConditionsScreen.temperatureInput(), temperature);
    await tap(weatherConditionsScreen.rain(rain));
    await tap(weatherConditionsScreen.continue());
}

/** Skips the front-view and equipment photos (the simulator has no camera). */
export async function skipLocationPhotos(): Promise<void> {
    await expect(capturePhotoScreen.frontViewHeading()).toBeDisplayed();
    await tap(capturePhotoScreen.skip());
    // The equipment photo is a second CapturePhotoScreen pushed on top of the
    // first; wait for it so the first screen's Skip isn't tapped twice.
    await expect(capturePhotoScreen.equipmentHeading()).toBeDisplayed();
    await tap(capturePhotoScreen.skip());
}

export async function skipEquipmentDetails(): Promise<void> {
    await expect(equipmentDetailsScreen.audioInput()).toBeDisplayed();
    await tap(equipmentDetailsScreen.skip());
}

/** Joins as the lead surveyor and completes setup, ending on the survey screen. */
export async function joinAsLeadAndCompleteSetup(lead: string): Promise<void> {
    await tap(welcomeScreen.joinAsSurveyor());
    await enterSharedSurveyorCode();
    // The code screen looks the survey up before navigating; without this wait
    // `~Continue` can still match its button rather than the confirmation's.
    await expect(codeConfirmationScreen.heading()).toBeDisplayed();
    await tap(codeConfirmationScreen.continue());
    await tap(selectSurveyorScreen.lead(lead));
    await expect(confirmSurveyorDetailsScreen.heading()).toBeDisplayed();
    await tap(confirmSurveyorDetailsScreen.continue());
    await enterStartWeather('18', 'Wet');
    await skipLocationPhotos();
    await skipEquipmentDetails();
    await expect(setupCompleteScreen.heading()).toBeDisplayed();
    await tap(setupCompleteScreen.next());
    await expect(surveyScreen.addObservation()).toBeDisplayed();
}
