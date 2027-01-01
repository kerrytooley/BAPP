export interface Visit {
    adminCode: string;
    surveyCode: string;
    /** As the app lists it, e.g. "12/08/2027, 04:30". */
    label: string;
}

/** State shared between steps within a single scenario run. */
export interface ScenarioState {
    adminCode?: string;
    surveyCode?: string;
    surveyDate?: string;
    surveyName?: string;
    postcode?: string;
    lead?: string;
    /** Whether the admin uploaded a red line boundary (adds the confirm-location step). */
    hasBoundary?: boolean;
    /** Host path of the export zip saved to the simulator's Files app. */
    exportZip?: string;
    /** The boundary's Storage path before the admin replaced it. */
    previousBoundaryRef?: string;
    /** In the add-visit journey, the two visits to the site. `surveyCode` and `adminCode` are the latest one's. */
    visits?: { first: Visit; second?: Visit };
}

export const state: ScenarioState = {};

export function resetState(): void {
    for (const key of Object.keys(state) as (keyof ScenarioState)[]) {
        delete state[key];
    }
}
