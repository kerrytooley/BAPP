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
  subscribeSurveyContext(surveyId: string, callback: (context: SurveyContext) => void): Unsubscribe;
}
