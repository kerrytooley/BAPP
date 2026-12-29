import { byId, byLabelPrefix, byTestId, byText } from '../support/selectors';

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

export const confirmLocationScreen = {
    heading: () => byText('Confirm Location'),
    continue: () => byId('Continue'),
};

export const weatherConditionsScreen = {
    temperatureInput: () => byId('weather-temperature-input'),
    cloudCoverInput: () => byId('weather-cloud-cover-input'),
    humidityInput: () => byId('weather-humidity-input'),
    windInput: () => byId('weather-wind-input'),
    // The end weather records rain in minutes rather than Wet/Dry.
    rainMinutesInput: () => byId('weather-rain-minutes-input'),
    rain: (option: 'Wet' | 'Dry') => byId(option),
    continue: () => byId('Continue'),
};

export const capturePhotoScreen = {
    frontViewHeading: () => byText('Front View of Property'),
    equipmentHeading: () => byText('Equipment Setup'),
    takePhoto: () => byId('Take Photo'),
    savePhoto: () => byId('Save photo and continue'),
    skip: () => byId('Skip'),
};

export const equipmentDetailsScreen = {
    audioInput: () => byId('audio-equipment-input'),
    videoInput: () => byId('video-equipment-input'),
    otherInput: () => byId('other-equipment-input'),
    continue: () => byId('Continue'),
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
    endSurvey: () => byId('End Survey'),
    noObservations: () => byText('Add a bat entry to see it here'),
    // Each observation tile names its species in its controls.
    seenCount: (species: string) => byTestId(`${species} seen count`),
    heardCount: (species: string) => byTestId(`${species} heard count`),
    addSeen: (species: string) => byId(`Add seen count for ${species}`),
    addHeard: (species: string) => byId(`Add heard count for ${species}`),
    edit: (species: string) => byId(`Edit ${species} observation`),
    delete: (species: string) => byId(`Delete ${species} observation`),
    toast: (prefix: string) => byLabelPrefix(prefix),
    undo: () => byId('Undo'),
};

export const selectSpeciesScreen = {
    heading: () => byText('Add New Bat Type'),
    species: (name: string) => byId(name),
    // The heading is shown uppercased, so match the section rather than its text.
    recentSection: () => byTestId('recently-used'),
    recent: (name: string) => byTestId(`Recently used ${name}`),
};

export const observationScreen = {
    title: (species: string) => byText(species),
    text: (value: string) => byText(value),
    increaseSeen: () => byId('Increase seen count'),
    decreaseSeen: () => byId('Decrease seen count'),
    increaseHeard: () => byId('Increase heard count'),
    decreaseHeard: () => byId('Decrease heard count'),
    seenCount: () => byTestId('seen-count'),
    heardCount: () => byTestId('heard-count'),
    emergence: (answer: 'Yes' | 'No') => byTestId(`emergence-${answer}`),
    frequencyInput: () => byId('observation-frequency-input'),
    directionInput: () => byId('observation-direction-input'),
    notesInput: () => byId('observation-notes-input'),
    // "Add overhead flight path" or, once drawn, "Edit overhead flight path A".
    overheadFlightPath: () => byLabelPrefix('Add overhead flight path'),
    editOverheadFlightPath: (letter: string) => byId(`Edit overhead flight path ${letter}`),
    save: () => byId('Save Observation'),
    delete: () => byId('Delete Observation'),
};

export const flightPathSheet = {
    canvas: () => byId('flight-path-canvas'),
    drawNew: () => byId('Draw new'),
    existingPath: (letter: string) => byId(`Flight path ${letter}`),
    save: () => byId('Save Flight Path'),
};

export const confirmModal = {
    title: (title: string) => byText(title),
};

export const setupIncompleteScreen = {
    heading: () => byText('Your survey setup is incomplete'),
    step: (label: string) => byText(`\u2022 ${label}`),
    completeSetup: () => byId('Complete setup'),
    returnToSurvey: () => byId('Return to survey'),
};

export const welcomeBackScreen = {
    heading: () => byTestId('welcome-back-heading'),
    continue: () => byId('Continue'),
};

export const surveySummaryScreen = {
    completeAndSave: () => byId('Complete and Save Survey'),
    sent: () => byText('Results sent'),
    done: () => byId('Done'),
};

export const surveyorCompleteScreen = {
    heading: () => byText('Survey completed'),
    review: () => byId('Review your results'),
    returnHome: () => byId('Return Home'),
};
