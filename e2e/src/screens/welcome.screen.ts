import { byId, byLabelPrefix } from '../support/selectors';

export const welcomeScreen = {
    joinAsAdmin: () => byId('Join as Survey Admin'),
    joinAsSurveyor: () => byId('Join as Surveyor'),
    recentSurveys: () => byId('Recent surveys'),
    // Ends with the visit's date and start time, when given.
    openRecentSurvey: (label: string) => byLabelPrefix(`Open ${label}`),
    visitGroup: (label: string, count: number) => byId(`${label}, ${count} visits`),
};
