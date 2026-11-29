import type { Survey, CreateSurveyInput, UpdateSurveyInput } from '../models/survey';
import type { SurveyContext } from '../survey-context';

export type Unsubscribe = () => void;

export interface SurveyRepository {
  create(input: CreateSurveyInput): Promise<Survey>;
  findById(id: string): Promise<Survey | null>;
  /** Resolves null only when no survey has the code. Rejects when the backend
   *  can't be reached to check (e.g. offline with nothing cached). */
  findByAdminCode(adminCode: string): Promise<Survey | null>;
  /** Same contract as {@link findByAdminCode}. */
  findBySurveyorCode(surveyorCode: string): Promise<Survey | null>;
  update(id: string, input: UpdateSurveyInput): Promise<Survey>;
  delete(id: string): Promise<void>;
  subscribeById(id: string, callback: (survey: Survey | null) => void): Unsubscribe;
  getSurveyContext(surveyId: string): Promise<SurveyContext>;
  subscribeSurveyContext(surveyId: string, callback: (context: SurveyContext) => void): Unsubscribe;
}
