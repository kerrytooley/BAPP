import {
  applySurveyorDefaults,
  compareSurveyors,
  type Surveyor,
  type CreateSurveyorInput,
  type UpdateSurveyorInput,
  type SurveyorRepository,
  type Unsubscribe,
} from '@bapp/domain';

let nextId = 1;

export class InMemorySurveyorRepository implements SurveyorRepository {
  private store = new Map<string, Surveyor>().set(
    'lead', {
    id: 'lead',
    surveyId: 'bift',
    locationId: 'locationLead',
    name: 'Karen',
    isLead: true,
    status: 'ready',
    data: {},
    createdAt: new Date,
    updatedAt: new Date,
  }).set(
    'next', {
    id: 'next',
    surveyId: 'bift',
    locationId: null,
    name: 'Bob',
    isLead: false,
    status: 'pending',
    data: {},
    createdAt: new Date,
    updatedAt: new Date,
  })
  private listeners = new Map<string, Set<(surveyors: Surveyor[]) => void>>();

  async create(input: CreateSurveyorInput): Promise<Surveyor> {
    const now = new Date();
    // Business defaults live in the domain normalizer; this backend owns only
    // id + timestamps + persistence.
    const surveyor: Surveyor = {
      id: String(nextId++),
      ...applySurveyorDefaults(input),
      createdAt: now,
      updatedAt: now,
    };
    this.store.set(surveyor.id, surveyor);
    this.notify(surveyor.surveyId);
    return clone(surveyor);
  }

  async findById(surveyId: string, id: string): Promise<Surveyor | null> {
    const s = this.store.get(id);
    return s && s.surveyId === surveyId ? clone(s) : null;
  }

  async findBySurveyId(surveyId: string): Promise<Surveyor[]> {
    return this.getBySurveyId(surveyId).map(clone);
  }

  async update(surveyId: string, id: string, input: UpdateSurveyorInput): Promise<Surveyor> {
    const existing = this.store.get(id);
    if (!existing || existing.surveyId !== surveyId) throw new Error(`Surveyor ${id} not found`);
    const updated: Surveyor = { ...existing, ...input, updatedAt: new Date() };
    this.store.set(id, updated);
    this.notify(updated.surveyId);
    return clone(updated);
  }

  async delete(surveyId: string, id: string): Promise<void> {
    const existing = this.store.get(id);
    if (!existing || existing.surveyId !== surveyId) return;
    this.store.delete(id);
    this.notify(existing.surveyId);
  }

  subscribeBySurveyId(surveyId: string, callback: (surveyors: Surveyor[]) => void): Unsubscribe {
    if (!this.listeners.has(surveyId)) this.listeners.set(surveyId, new Set());
    this.listeners.get(surveyId)!.add(callback);
    callback(this.getBySurveyId(surveyId).map(clone));
    return () => { this.listeners.get(surveyId)?.delete(callback); };
  }

  private getBySurveyId(surveyId: string): Surveyor[] {
    return [...this.store.values()].filter(s => s.surveyId === surveyId).sort(compareSurveyors);
  }

  private notify(surveyId: string): void {
    const cbs = this.listeners.get(surveyId);
    if (!cbs) return;
    const value = this.getBySurveyId(surveyId).map(clone);
    for (const cb of cbs) cb(value);
  }
}

function clone<T>(obj: T): T {
  return structuredClone(obj);
}
