import { Given, When, Then, DataTable } from '@wdio/cucumber-framework';
import { expect } from '@wdio/globals';

import {
    capturePhotoScreen,
    setupIncompleteScreen,
    surveyScreen,
    surveyorCompleteScreen,
} from '../screens/surveyor.screen';
import {
    addLocationPhotos,
    confirmLocationIfPinned,
    continueToSurvey,
    endSurvey,
    enterEquipmentDetails,
    enterFullStartWeather,
    enterStartWeather,
    joinAsLead,
    joinAsLeadAndCompleteSetup,
    reenterSurvey,
    returnHome,
    skipEquipmentDetails,
    skipLocationPhotos,
} from '../flows/surveyor';
import { tap } from '../support/actions';

Given(/^the lead surveyor "(.*)" has joined and entered the start weather$/, async (lead: string) => {
    await joinAsLead(lead);
    await enterStartWeather('18', 'Wet');
    await confirmLocationIfPinned();
    await expect(capturePhotoScreen.frontViewHeading()).toBeDisplayed();
});

Given(/^the lead surveyor "(.*)" has finished setup without the photos or equipment details$/, async (lead: string) => {
    await joinAsLeadAndCompleteSetup(lead);
});

Given(/^the lead surveyor "(.*)" has completed every setup step$/, async (lead: string) => {
    await joinAsLead(lead);
    await enterFullStartWeather();
    await confirmLocationIfPinned();
    await addLocationPhotos();
    await enterEquipmentDetails('AudioMoth 1', 'Night camera 2', 'Spare batteries');
    await continueToSurvey();
});

Given('the lead surveyor has ended the survey', endSurvey);

When('the surveyor returns home', returnHome);

When('the surveyor re-enters the survey', reenterSurvey);

When('the surveyor re-enters the completed survey', reenterSurvey);

Then('the surveyor picks up at the front view photo', async () => {
    await expect(capturePhotoScreen.frontViewHeading()).toBeDisplayed();
});

Then('the surveyor is told their setup is incomplete:', async (table: DataTable) => {
    await expect(setupIncompleteScreen.heading()).toBeDisplayed();
    for (const [step] of table.raw()) await expect(setupIncompleteScreen.step(step)).toBeDisplayed();
});

When('the surveyor completes the missing setup', async () => {
    await tap(setupIncompleteScreen.completeSetup());
});

When('the surveyor goes back to the survey', async () => {
    await tap(setupIncompleteScreen.returnToSurvey());
});

Then('the surveyor is back on the survey screen', async () => {
    await expect(surveyScreen.addObservation()).toBeDisplayed();
});

Then('the surveyor is told the survey is complete', async () => {
    await expect(surveyorCompleteScreen.heading()).toBeDisplayed();
});

Then('the surveyor completes the front view and equipment steps again', async () => {
    await expect(capturePhotoScreen.frontViewHeading()).toBeDisplayed();
    await skipLocationPhotos();
    await skipEquipmentDetails();
});
