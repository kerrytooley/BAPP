/** State shared between steps within a single scenario run. */
export interface ScenarioState {
    adminCode?: string;
    surveyCode?: string;
    surveyDate?: string;
}

export const state: ScenarioState = {};

export function resetState(): void {
    for (const key of Object.keys(state) as (keyof ScenarioState)[]) {
        delete state[key];
    }
}
