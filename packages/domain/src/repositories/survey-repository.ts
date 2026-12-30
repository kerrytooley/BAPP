import type { Survey, CreateSurveyInput, UpdateSurveyInput } from '../models/survey';
import type { SurveyContext } from '../survey-context';
import type { SurveyCodes } from '../membership';

export type Unsubscribe = () => void;

export interface SurveyRepository {
  /** Creates the survey with this device as its first member and admin, and
   *  registers its codes. Offline-capable. */
  create(input: CreateSurveyInput): Promise<Survey>;
  findById(id: string): Promise<Survey | null>;
  /** The survey's codes. Only admins can read them; resolves null otherwise. */
  getCodes(surveyId: string): Promise<SurveyCodes | null>;
  update(id: string, input: UpdateSurveyInput): Promise<Survey>;
  /** Deletes the survey document, its children, codes and membership records.
   *  Needs a connection (rejects with ConnectionRequiredError offline). Media is
   *  deleted separately, first. */
  delete(id: string): Promise<void>;
  subscribeById(id: string, callback: (survey: Survey | null) => void): Unsubscribe;
  getSurveyContext(surveyId: string): Promise<SurveyContext>;
  /**
   * Live survey context. `onLost` is called at most once if this device can no
   * longer reach the survey: it was deleted, its access was removed, or the
   * server rejected one of its queued writes.
   */
  subscribeSurveyContext(
    surveyId: string,
    callback: (context: SurveyContext) => void,
    onLost?: () => void,
  ): Unsubscribe;
}
