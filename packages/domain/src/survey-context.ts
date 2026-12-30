import type { Survey } from './models/survey';
import type { Location } from './models/location';
import type { Surveyor } from './models/surveyor';
import type { Observation } from './models/observation';

export interface SurveyContext {
  survey: Survey;
  locations: Location[];
  /** Active surveyors only; anyone removed is in `removedSurveyors`. */
  surveyors: Surveyor[];
  /**
   * Surveyors removed after recording observations: their name is gone, their
   * observations stay. Set by `SurveyService`; repositories leave it out.
   */
  removedSurveyors?: Surveyor[];
  observations: Observation[];
}

/** How a removed surveyor is shown wherever their observations still appear. */
export const REMOVED_SURVEYOR_NAME = 'Removed surveyor';

/** Whether a surveyor was removed (anonymised) but kept for their observations. */
export function isRemovedSurveyor(surveyor: Surveyor): boolean {
  return surveyor.data?.removedAt != null;
}

/** Move removed surveyors out of `surveyors` and into `removedSurveyors`. */
export function separateRemovedSurveyors(context: SurveyContext): SurveyContext {
  const all = [...context.surveyors, ...(context.removedSurveyors ?? [])];
  return {
    ...context,
    surveyors: all.filter(s => !isRemovedSurveyor(s)),
    removedSurveyors: all.filter(isRemovedSurveyor),
  };
}
