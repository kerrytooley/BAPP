import { $$ } from '@wdio/globals';

import { byId, byLabelPrefix, byTestId, byText, textAfter } from '../support/selectors';

export const beginScreen = {
    beginNewSurvey: () => byId('Begin a new survey'),
    continueExistingSurvey: () => byId('Continue existing survey'),
};

export const walkthroughScreen = {
    getStarted: () => byId("Let's get started"),
};

/** The "I agree to the terms" checkbox shown on create and admin join, once per terms version. */
export const termsCheckbox = () => byTestId('terms-checkbox');

export const createSurveyScreen = {
    nameInput: () => byId('survey-name-input'),
    postcodeInput: () => byId('survey-postcode-input'),
    // Date/time fields display their value as the label, so they are located by testID.
    dateField: 'survey-date-input',
    startTimeField: 'survey-start-time-input',
    sunsetTimeField: 'survey-sunset-time-input',
    endTimeField: 'survey-end-time-input',
    markSite: () => byTestId('mark-site'),
    siteMarked: () => byText('Site marked'),
    changeSitePin: () => byTestId('change-site-pin'),
    usePostcode: (postcode: string) => byLabelPrefix(`Use ${postcode}`),
    dusk: () => byTestId('survey-type-dusk'),
    calculatedForSite: () => byText('Calculated for the marked site.'),
    continue: () => byId('Continue'),
    error: (message: string) => byText(message),
    editHeading: () => byText('Edit Survey Details'),
    visitHeading: () => byText('Add Another Visit'),
    save: () => byId('Save'),
};

/** The full-screen map for marking the site. */
export const siteMapScreen = {
    map: () => byTestId('site-map'),
    useLocation: () => byId('Use this location'),
};

export const saveAdminCodeScreen = {
    heading: () => byText('Save Your Admin Code'),
    // CodeShare sets accessibilityLabel to the code value, so locate it by testID.
    code: () => byTestId('survey-code'),
    accessWarning: () => byLabelPrefix('Anyone with the admin code can edit or delete this survey'),
    continue: () => byId('Continue'),
};

export const uploadBoundaryScreen = {
    heading: () => byText('Upload Red Line Boundary'),
    upload: () => byId('Tap to upload'),
    notCopied: () => byLabelPrefix('There was no boundary to copy from the earlier visit'),
    chooseAgain: () => byId('Tap to choose again'),
    continue: () => byId('Continue'),
    skip: () => byId('Skip'),
    save: () => byId('Save'),
};

// The upload area's action sheet (native on iOS).
export const uploadSourceSheet = {
    photoLibrary: () => byId('Photo Library'),
};

export const addSurveyorScreen = {
    editHeading: () => byText('Edit Surveyors'),
    leadNameInput: () => byId('lead-surveyor-name-input'),
    // Every non-lead card shares these, in display order.
    surveyorNameInputs: () => $$('~surveyor-name-input'),
    removeSurveyorButtons: () => $$('~Remove Add Surveyor'),
    addSurveyor: () => byId('Add More Surveyors'),
    addLocation: () => byId('Add Surveyor Location'),
    editLocation: () => byId('Edit Surveyor Location'),
    continue: () => byId('Continue'),
    save: () => byId('Save'),
    removeUnnamed: () => byId('Remove and continue'),
};

export const locationSheet = {
    pinLayer: () => byTestId('location-pin-layer'),
    save: () => byId('Save Location'),
};

export const reviewScreen = {
    heading: () => byText('Review Survey Details'),
    completeSetup: () => byId('Complete Survey Setup'),
};

export const shareCodeScreen = {
    code: () => byTestId('survey-code'),
    deletionNotice: () => byLabelPrefix('All data from this survey will be deleted on '),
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
    // Setup rows ("Survey details", "Red line boundary", "Surveyors & locations").
    edit: (rowLabel: string) => byId(`Edit ${rowLabel}`),
    export: () => byId('Export & Share Survey Report'),
    addVisit: () => byId('Add another visit'),
    // Ends with the visit's date and start time, or when it was added.
    openVisit: (label: string) => byLabelPrefix(`See visit ${label}`),
    exporting: () => byText('Generating export…'),
};
