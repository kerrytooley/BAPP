import type { Location, CreateLocationInput, UpdateLocationInput } from '../models/location';
import type { Unsubscribe } from './survey-repository';

/** Every lookup is scoped to its survey: access is granted per survey, so there
 *  are no lookups across surveys. */
export interface LocationRepository {
  create(input: CreateLocationInput): Promise<Location>;
  findById(surveyId: string, id: string): Promise<Location | null>;
  findBySurveyId(surveyId: string): Promise<Location[]>;
  update(surveyId: string, id: string, input: UpdateLocationInput): Promise<Location>;
  delete(surveyId: string, id: string): Promise<void>;
  subscribeBySurveyId(surveyId: string, callback: (locations: Location[]) => void): Unsubscribe;
}
