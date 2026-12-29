import type { Surveyor, CreateSurveyorInput, UpdateSurveyorInput } from '../models/surveyor';
import type { Unsubscribe } from './survey-repository';

/** Every lookup is scoped to its survey (see LocationRepository). */
export interface SurveyorRepository {
  create(input: CreateSurveyorInput): Promise<Surveyor>;
  findById(surveyId: string, id: string): Promise<Surveyor | null>;
  findBySurveyId(surveyId: string): Promise<Surveyor[]>;
  update(surveyId: string, id: string, input: UpdateSurveyorInput): Promise<Surveyor>;
  delete(surveyId: string, id: string): Promise<void>;
  subscribeBySurveyId(surveyId: string, callback: (surveyors: Surveyor[]) => void): Unsubscribe;
}
