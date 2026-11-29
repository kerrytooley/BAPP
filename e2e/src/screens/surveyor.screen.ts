import { byId, byTestId, byText } from '../support/selectors';

export const inputCodeScreen = {
    codeInput: () => byId('survey-code-input'),
    continue: () => byId('Continue'),
    error: (message: string) => byText(message),
};

export const codeConfirmationScreen = {
    heading: () => byTestId('confirmation-heading'),
    // The survey title carries a dynamic value (name - postcode), so it is
    // located by its testID rather than by an accessibility label.
    surveyTitle: () => byTestId('confirmation-survey-title'),
    surveyDate: () => byTestId('confirmation-survey-date'),
    continue: () => byId('Continue'),
};

export const selectSurveyorScreen = {
    // Each surveyor renders as a Button whose label (and thus testID /
    // accessibility-id) is "Lead Surveyor: <name>" for the lead, or the plain
    // name otherwise.
    lead: (name: string) => byId(`Lead Surveyor: ${name}`),
    surveyor: (name: string) => byId(name),
};

export const confirmSurveyorDetailsScreen = {
    heading: () => byText('Confirm Surveyor Details'),
    text: (value: string) => byText(value),
    continue: () => byId('Continue'),
};

export const weatherConditionsScreen = {
    temperatureInput: () => byId('weather-temperature-input'),
    rain: (option: 'Wet' | 'Dry') => byId(option),
    continue: () => byId('Continue'),
};

export const capturePhotoScreen = {
    frontViewHeading: () => byText('Front View of Property'),
    equipmentHeading: () => byText('Equipment Setup'),
    skip: () => byId('Skip'),
};

export const equipmentDetailsScreen = {
    audioInput: () => byId('audio-equipment-input'),
    skip: () => byId('Skip'),
};

export const setupCompleteScreen = {
    heading: () => byText('Survey Setup Complete!'),
    next: () => byId('Next'),
};

export const surveyScreen = {
    addObservation: () => byId('Add new bat observation'),
    addNote: () => byId('Add survey note'),
    returnHome: () => byId('Return home'),
};
