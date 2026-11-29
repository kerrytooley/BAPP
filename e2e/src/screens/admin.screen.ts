import { byId, byLabelPrefix, byTestId, byText, textAfter } from '../support/selectors';

export const beginScreen = {
    beginNewSurvey: () => byId('Begin a new survey'),
    continueExistingSurvey: () => byId('Continue existing survey'),
};

export const walkthroughScreen = {
    getStarted: () => byId("Let's get started"),
};

export const createSurveyScreen = {
    nameInput: () => byId('survey-name-input'),
    postcodeInput: () => byId('survey-postcode-input'),
    // Date/time fields display their value as the label, so they are located by testID.
    dateField: 'survey-date-input',
    startTimeField: 'survey-start-time-input',
    sunsetTimeField: 'survey-sunset-time-input',
    endTimeField: 'survey-end-time-input',
    continue: () => byId('Continue'),
    error: (message: string) => byText(message),
};

export const saveAdminCodeScreen = {
    heading: () => byText('Save Your Admin Code'),
    // CodeShare sets accessibilityLabel to the code value, so locate it by testID.
    code: () => byTestId('survey-code'),
    continue: () => byId('Continue'),
};

export const uploadBoundaryScreen = {
    skip: () => byId('Skip'),
};

export const addSurveyorScreen = {
    leadNameInput: () => byId('lead-surveyor-name-input'),
    continue: () => byId('Continue'),
};

export const reviewScreen = {
    heading: () => byText('Review Survey Details'),
    completeSetup: () => byId('Complete Survey Setup'),
};

export const shareCodeScreen = {
    code: () => byTestId('survey-code'),
    returnHome: () => byId('Return Home'),
};

export const adminCodeScreen = {
    codeInput: () => byId('admin-code-input'),
    continue: () => byId('Continue'),
    // The modal is exposed as one element labelled "<title>, <message>, OK".
    notFound: () => byLabelPrefix('Survey not found'),
    connectionError: () => byLabelPrefix("Couldn't load the survey"),
    dismissError: () => byId('OK'),
};

export const surveyStatusScreen = {
    heading: () => byText('Survey Status'),
    text: (value: string) => byText(value),
    // The value shown next to a row label, e.g. "Start time" -> "20:00".
    valueOf: (rowLabel: string) => textAfter(rowLabel),
    // The code's accessibility label ("Surveyor code <code>") differs from its
    // text, so it is matched by label: Android content-desc, iOS accessibility id.
    surveyorCode: (code: string) => byId(`Surveyor code ${code}`),
    // Expandable sections: "Survey setup", "Lead Surveyor: <name>" or "<name>".
    expandable: (label: string) => byId(label),
};
