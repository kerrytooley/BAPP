import { browser, expect } from '@wdio/globals';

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
    confirmLocationScreen,
    selectSpeciesScreen,
    observationScreen,
    flightPathSheet,
    welcomeBackScreen,
    surveySummaryScreen,
    confirmModal,
} from '../screens/surveyor.screen';
import { tap, tapWhenEnabled, enterText, enterMultilineText, readText, scrollIntoView, drawStroke } from '../support/actions';
import { acceptSystemAlert, addPhotoToLibrary, pickNewestPhoto, tapLowest, withNativeSheets } from '../support/device';
import { state } from '../support/world';
import { byId, byText } from '../support/selectors';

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

/** Fills in every start weather field, so the step counts as complete rather than incomplete. */
export async function enterFullStartWeather(): Promise<void> {
    await enterText(weatherConditionsScreen.temperatureInput(), '18');
    await enterText(weatherConditionsScreen.cloudCoverInput(), '40');
    await enterText(weatherConditionsScreen.humidityInput(), '70');
    await enterText(weatherConditionsScreen.windInput(), '2');
    await tap(weatherConditionsScreen.rain('Dry'));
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

/** From the welcome screen, joins as the lead surveyor and confirms their details, ending on the start weather. */
export async function joinAsLead(lead: string): Promise<void> {
    await tap(welcomeScreen.joinAsSurveyor());
    await enterSharedSurveyorCode();
    // The code screen looks the survey up before navigating; without this wait
    // `~Continue` can still match its button rather than the confirmation's.
    await expect(codeConfirmationScreen.heading()).toBeDisplayed();
    await tapWhenEnabled(codeConfirmationScreen.continue());
    await tap(selectSurveyorScreen.lead(lead));
    await expect(confirmSurveyorDetailsScreen.heading()).toBeDisplayed();
    await tapWhenEnabled(confirmSurveyorDetailsScreen.continue());
}

/** With a red line boundary, the lead confirms their pinned location after the start weather. */
export async function confirmLocationIfPinned(): Promise<void> {
    if (!state.hasBoundary) return;
    await expect(confirmLocationScreen.heading()).toBeDisplayed();
    await tap(confirmLocationScreen.continue());
}

/**
 * Adds the current location photo (front view or equipment) from the photo
 * library. The simulator has no camera, so "Take Photo" falls back to the
 * library; this is iOS only (the Android emulator opens its camera app).
 */
export async function addLocationPhotoFromLibrary(fixture: 'front-view.jpg' | 'equipment.jpg'): Promise<void> {
    await addPhotoToLibrary(fixture);
    await withNativeSheets(async () => {
        await tap(capturePhotoScreen.takePhoto());
        await acceptSystemAlert(); // camera permission
        await pickNewestPhoto();
    });
    await tap(capturePhotoScreen.savePhoto());
}

export async function addLocationPhotos(): Promise<void> {
    await expect(capturePhotoScreen.frontViewHeading()).toBeDisplayed();
    await addLocationPhotoFromLibrary('front-view.jpg');
    await expect(capturePhotoScreen.equipmentHeading()).toBeDisplayed();
    await addLocationPhotoFromLibrary('equipment.jpg');
}

export async function enterEquipmentDetails(audio: string, video: string, other: string): Promise<void> {
    await enterText(equipmentDetailsScreen.audioInput(), audio);
    await enterText(equipmentDetailsScreen.videoInput(), video);
    await enterMultilineText(equipmentDetailsScreen.otherInput(), other);
    await tap(equipmentDetailsScreen.continue());
}

export async function continueToSurvey(): Promise<void> {
    await expect(setupCompleteScreen.heading()).toBeDisplayed();
    await tap(setupCompleteScreen.next());
    await expect(surveyScreen.addObservation()).toBeDisplayed();
}

/**
 * Joins as the lead surveyor and completes setup, ending on the survey screen.
 * By default the photos and equipment details are skipped; with `photos` they
 * are added from the photo library (iOS only).
 */
export async function joinAsLeadAndCompleteSetup(lead: string, { photos = false } = {}): Promise<void> {
    await joinAsLead(lead);
    await enterStartWeather('18', 'Wet');
    await confirmLocationIfPinned();
    if (photos) {
        await addLocationPhotos();
        await enterEquipmentDetails('AudioMoth 1', 'Night camera 2', 'Spare batteries');
    } else {
        await skipLocationPhotos();
        await skipEquipmentDetails();
    }
    await continueToSurvey();
}

/**
 * Leaves for the welcome screen with the header's home button. The survey
 * screen saves and goes home by itself; other screens ask to confirm first,
 * in a modal whose button shares the header button's label.
 */
export async function returnHome(): Promise<void> {
    const onSurvey = await surveyScreen.addObservation().isDisplayed().catch(() => false);
    await tap(surveyScreen.returnHome());
    if (!onSurvey) {
        // Setup screens ask first; the confirm button shares the header button's label.
        await expect(byText('Return home?')).toBeDisplayed();
        await tapLowest('~Return home');
    }
    await expect(welcomeScreen.joinAsSurveyor()).toBeDisplayed();
}

/**
 * From the welcome screen, reopens the survey from the recent surveys menu,
 * the way a returning surveyor on the same phone picks up where they left off.
 */
export async function reenterSurvey(): Promise<void> {
    await tap(welcomeScreen.recentSurveys());
    await tap(welcomeScreen.openRecentSurvey(`${state.surveyName} - ${state.postcode}`));
    await expect(codeConfirmationScreen.heading()).toBeDisplayed();
    await tapWhenEnabled(codeConfirmationScreen.continue());
    await expect(welcomeBackScreen.heading()).toBeDisplayed();
    await tap(welcomeBackScreen.continue());
}

export interface ObservationDetails {
    seen?: number;
    heard?: number;
    emergence?: 'Yes' | 'No';
    frequency?: string;
    direction?: string;
    notes?: string;
}

async function setCount(read: () => ReturnType<typeof observationScreen.seenCount>, increase: () => ReturnType<typeof observationScreen.seenCount>, decrease: () => ReturnType<typeof observationScreen.seenCount>, target: number): Promise<void> {
    // The counts sit near the top; drawing a flight path leaves the form scrolled past them.
    await scrollIntoView(read(), 'down');
    for (let i = 0; i < 50; i++) {
        const current = Number(await readText(read()));
        if (current === target) return;
        await tap(current < target ? increase() : decrease());
    }
    throw new Error(`Couldn't set the count to ${target}`);
}

/** Fills in the observation screen; only the given fields are changed. */
export async function fillObservation(details: ObservationDetails): Promise<void> {
    if (details.seen !== undefined) {
        await setCount(observationScreen.seenCount, observationScreen.increaseSeen, observationScreen.decreaseSeen, details.seen);
    }
    if (details.heard !== undefined) {
        await setCount(observationScreen.heardCount, observationScreen.increaseHeard, observationScreen.decreaseHeard, details.heard);
    }
    if (details.emergence) await tap(observationScreen.emergence(details.emergence));
    if (details.frequency !== undefined) {
        await scrollIntoView(observationScreen.frequencyInput());
        await enterText(observationScreen.frequencyInput(), details.frequency);
    }
    if (details.direction !== undefined) {
        await scrollIntoView(observationScreen.directionInput());
        await enterText(observationScreen.directionInput(), details.direction);
    }
    if (details.notes !== undefined) {
        await scrollIntoView(observationScreen.notesInput());
        await enterMultilineText(observationScreen.notesInput(), details.notes);
    }
}

/** From the survey screen, opens the list of bat types to pick from. */
export async function openSpeciesList(): Promise<void> {
    await tap(surveyScreen.addObservation());
    await expect(selectSpeciesScreen.heading()).toBeDisplayed();
}

/** From the survey screen, picks a species, which opens a new observation for it. */
export async function startObservation(species: string): Promise<void> {
    await openSpeciesList();
    await scrollIntoView(selectSpeciesScreen.species(species));
    await tap(selectSpeciesScreen.species(species));
    await expect(observationScreen.title(species)).toBeDisplayed();
}

export async function saveObservation(): Promise<void> {
    await scrollIntoView(observationScreen.save());
    await tap(observationScreen.save());
    await expect(surveyScreen.addObservation()).toBeDisplayed();
}

export async function addObservation(species: string, details: ObservationDetails = {}): Promise<void> {
    await startObservation(species);
    await fillObservation(details);
    await saveObservation();
}

/** On the observation screen, draws a new overhead flight path on the boundary image and saves it. */
export async function drawOverheadFlightPath(): Promise<void> {
    await scrollIntoView(observationScreen.overheadFlightPath());
    await tap(observationScreen.overheadFlightPath());
    // The sheet's title isn't exposed to XCUITest, so wait for its canvas.
    await flightPathSheet.canvas().waitForExist({ timeout: 20000 });
    await browser.pause(500); // let the sheet finish sliding up
    await drawStroke(flightPathSheet.canvas());
    await expect(flightPathSheet.save()).toBeEnabled();
    await tap(flightPathSheet.save());
    // The sheet animates closed before the button's label updates.
    await browser.pause(500);
}

/** On the observation screen, reuses an existing overhead flight path (e.g. "A"). */
export async function reuseOverheadFlightPath(letter: string): Promise<void> {
    await scrollIntoView(observationScreen.overheadFlightPath());
    await tap(observationScreen.overheadFlightPath());
    await flightPathSheet.canvas().waitForExist({ timeout: 20000 });
    await tap(flightPathSheet.existingPath(letter));
    await tap(flightPathSheet.save());
    await browser.pause(500);
}

/** As the lead, ends the survey, records the end weather and sends the results, ending on the welcome screen. */
export async function endSurvey(): Promise<void> {
    await scrollIntoView(surveyScreen.endSurvey());
    await tap(surveyScreen.endSurvey());
    await expect(confirmModal.title('End survey?')).toBeDisplayed();
    await tap(byId('End survey'));
    await enterText(weatherConditionsScreen.temperatureInput(), '14');
    await enterText(weatherConditionsScreen.rainMinutesInput(), '0');
    await tap(weatherConditionsScreen.continue());
    await scrollIntoView(surveySummaryScreen.completeAndSave());
    await tap(surveySummaryScreen.completeAndSave());
    await expect(surveySummaryScreen.sent()).toBeDisplayed();
    await tap(surveySummaryScreen.done());
    await expect(welcomeScreen.joinAsSurveyor()).toBeDisplayed();
}
