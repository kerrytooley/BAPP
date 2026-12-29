import type { Observation, CreateObservationInput, UpdateObservationInput } from '../models/observation';
import type { Unsubscribe } from './survey-repository';

/** Every lookup is scoped to its survey (see LocationRepository). */
export interface ObservationRepository {
  create(input: CreateObservationInput): Promise<Observation>;
  findById(surveyId: string, id: string): Promise<Observation | null>;
  findBySurveyId(surveyId: string): Promise<Observation[]>;
  findByLocationId(surveyId: string, locationId: string): Promise<Observation[]>;
  update(surveyId: string, id: string, input: UpdateObservationInput): Promise<Observation>;
  delete(surveyId: string, id: string): Promise<void>;
  subscribeByLocationId(surveyId: string, locationId: string, callback: (observations: Observation[]) => void): Unsubscribe;
  subscribeBySurveyId(surveyId: string, callback: (observations: Observation[]) => void): Unsubscribe;
}
