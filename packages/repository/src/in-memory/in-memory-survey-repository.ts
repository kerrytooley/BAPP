import {
  applySurveyDefaults,
  retentionDeadline,
  type Survey,
  type CreateSurveyInput,
  type UpdateSurveyInput,
  type SurveyRepository,
  type SurveyContext,
  type SurveyCodes,
  type CodeTarget,
  type SurveyRole,
  type Unsubscribe,
  type LocationRepository,
  type SurveyorRepository,
  type ObservationRepository,
} from '@bapp/domain';

let nextId = 1;

/** Who's signed in, for backends that record membership. */
export interface Identity {
  currentUid(): string | null;
}

const DEFAULT_IDENTITY: Identity = { currentUid: () => 'local-device' };

/**
 * In-memory survey backend. Mirrors the membership model closely enough for the
 * domain tests: the creator is the first member and admin, codes are stored
 * apart from the survey and readable only by admins, and a code collision
 * rejects the create.
 */
export class InMemorySurveyRepository implements SurveyRepository {
  private store = new Map<string, Survey>().set('bift', {
    id: 'bift',
    projectId: null,
    name: 'BERS Survey 1',
    postcode: 'HW17 4TR',
    sitePin: null,
    date: new Date,
    sunsetTime: new Date(Date.now() + 480000),
    startTime: new Date(Date.now() + 36000),
    endTime: new Date(Date.now() + 7200000),
    boundary: null,
    status: 'draft',
    startWeather: { temperature: '1', wind: '1', humidity: '1', rain: '1', cloudCover: '1' },
    endWeather: { temperature: '1', wind: '1', humidity: '1', rain: '1', cloudCover: '1' },
    data: {},
    expiresAt: retentionDeadline(new Date()),
    memberUids: [],
    adminUids: [],
    termsVersion: null,
    termsAcceptedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  private codes = new Map<string, SurveyCodes>().set('bift', { adminCode: 'abcdef', surveyorCode: '123456' });
  private listeners = new Map<string, Set<(survey: Survey | null) => void>>();

  constructor(
    private readonly locationRepository?: LocationRepository,
    private readonly surveyorRepository?: SurveyorRepository,
    private readonly observationRepository?: ObservationRepository,
    private readonly identity: Identity = DEFAULT_IDENTITY,
  ) { }

  async create(input: CreateSurveyInput): Promise<Survey> {
    const uid = this.identity.currentUid();
    if (!uid) throw new Error('Not signed in');
    for (const code of [input.codes.adminCode, input.codes.surveyorCode]) {
      if (this.resolveCode(code)) throw new Error('Code already in use');
    }
    const now = new Date();
    const survey: Survey = {
      id: String(nextId++),
      ...applySurveyDefaults(input),
      memberUids: [uid],
      adminUids: [uid],
      createdAt: now,
      updatedAt: now,
    };
    this.store.set(survey.id, survey);
    this.codes.set(survey.id, { ...input.codes });
    this.notify(survey.id);
    return clone(survey);
  }

  async findById(id: string): Promise<Survey | null> {
    const s = this.store.get(id);
    return s ? clone(s) : null;
  }

  async getCodes(surveyId: string): Promise<SurveyCodes | null> {
    const survey = this.store.get(surveyId);
    const uid = this.identity.currentUid();
    if (!survey || !uid || !survey.adminUids.includes(uid)) return null;
    const codes = this.codes.get(surveyId);
    return codes ? { ...codes } : null;
  }

  async update(id: string, input: UpdateSurveyInput): Promise<Survey> {
    const existing = this.store.get(id);
    if (!existing) throw new Error(`Survey ${id} not found`);
    const updated: Survey = { ...existing, ...input, updatedAt: new Date() };
    this.store.set(id, updated);
    this.notify(id);
    return clone(updated);
  }

  async delete(id: string): Promise<void> {
    if (this.locationRepository && this.surveyorRepository && this.observationRepository) {
      for (const o of await this.observationRepository.findBySurveyId(id)) await this.observationRepository.delete(id, o.id);
      for (const s of await this.surveyorRepository.findBySurveyId(id)) await this.surveyorRepository.delete(id, s.id);
      for (const l of await this.locationRepository.findBySurveyId(id)) await this.locationRepository.delete(id, l.id);
    }
    this.codes.delete(id);
    this.store.delete(id);
    this.notify(id);
  }

  subscribeById(id: string, callback: (survey: Survey | null) => void): Unsubscribe {
    if (!this.listeners.has(id)) this.listeners.set(id, new Set());
    this.listeners.get(id)!.add(callback);
    callback(this.store.has(id) ? clone(this.store.get(id)!) : null);
    return () => { this.listeners.get(id)?.delete(callback); };
  }

  async getSurveyContext(surveyId: string): Promise<SurveyContext> {
    const survey = this.store.get(surveyId);
    if (!survey) throw new Error(`Survey ${surveyId} not found`);
    if (!this.locationRepository || !this.surveyorRepository || !this.observationRepository) {
      throw new Error('getSurveyContext requires location, surveyor, and observation repositories');
    }
    const [locations, surveyors, observations] = await Promise.all([
      this.locationRepository.findBySurveyId(surveyId),
      this.surveyorRepository.findBySurveyId(surveyId),
      this.observationRepository.findBySurveyId(surveyId),
    ]);
    return { survey: clone(survey), locations, surveyors, observations };
  }

  subscribeSurveyContext(
    surveyId: string,
    callback: (context: SurveyContext) => void,
    onLost?: () => void,
  ): Unsubscribe {
    // Composed live read: the survey doc plus each child collection, merged and
    // re-emitted on any change — the in-memory mirror of the Firebase repo's
    // four-listener fan-out. Requires the child repos (same guard as
    // getSurveyContext); without them there is no context to compose.
    if (!this.locationRepository || !this.surveyorRepository || !this.observationRepository) {
      throw new Error('subscribeSurveyContext requires location, surveyor, and observation repositories');
    }
    let survey: Survey | null = null;
    let locations: SurveyContext['locations'] = [];
    let surveyors: SurveyContext['surveyors'] = [];
    let observations: SurveyContext['observations'] = [];

    const emit = () => {
      if (!survey) return; // wait for the survey itself before emitting a context
      callback({ survey: clone(survey), locations, surveyors, observations });
    };

    // Mirrors the membership rules: the device loses the survey when it is
    // deleted or its uid leaves memberUids.
    const uid = this.identity.currentUid();
    let lost = false;
    let wasMember = false;
    const checkAccess = (s: Survey | null) => {
      const member = s !== null && uid !== null && s.memberUids.includes(uid);
      const gone = s === null ? survey !== null : wasMember && !member;
      wasMember = wasMember || member;
      if (gone && !lost && onLost) { lost = true; onLost(); }
    };

    const unsubscribes = [
      this.subscribeById(surveyId, (s) => { checkAccess(s); survey = s; emit(); }),
      this.locationRepository.subscribeBySurveyId(surveyId, (l) => { locations = l; emit(); }),
      this.surveyorRepository.subscribeBySurveyId(surveyId, (s) => { surveyors = s; emit(); }),
      this.observationRepository.subscribeBySurveyId(surveyId, (o) => { observations = o; emit(); }),
    ];

    return () => { for (const unsubscribe of unsubscribes) unsubscribe(); };
  }

  // --- Membership (used by InMemoryMembershipGateway) ---

  /** A survey's codes regardless of who's asking (the gateway's view of the backend). */
  storedCodes(surveyId: string): SurveyCodes | null {
    const codes = this.codes.get(surveyId);
    return codes ? { ...codes } : null;
  }

  /** The survey and role a code belongs to, or null. */
  resolveCode(code: string): CodeTarget | null {
    for (const [surveyId, codes] of this.codes) {
      if (codes.adminCode === code) return { surveyId, role: 'admin' };
      if (codes.surveyorCode === code) return { surveyId, role: 'surveyor' };
    }
    return null;
  }

  addMember(surveyId: string, uid: string, role: SurveyRole): void {
    const survey = this.store.get(surveyId);
    if (!survey) throw new Error(`Survey ${surveyId} not found`);
    const memberUids = survey.memberUids.includes(uid) ? survey.memberUids : [...survey.memberUids, uid];
    const adminUids = role === 'admin' && !survey.adminUids.includes(uid) ? [...survey.adminUids, uid] : survey.adminUids;
    this.store.set(surveyId, { ...survey, memberUids, adminUids, updatedAt: new Date() });
    this.notify(surveyId);
  }

  swapCodes(surveyId: string, next: SurveyCodes, removeUids: string[]): void {
    const survey = this.store.get(surveyId);
    if (!survey) throw new Error(`Survey ${surveyId} not found`);
    const adminUids = survey.adminUids.filter((u) => !removeUids.includes(u));
    if (adminUids.length === 0) throw new Error('A survey needs at least one admin');
    this.codes.set(surveyId, { ...next });
    this.store.set(surveyId, {
      ...survey,
      memberUids: survey.memberUids.filter((u) => !removeUids.includes(u)),
      adminUids,
      updatedAt: new Date(),
    });
    this.notify(surveyId);
  }

  private notify(id: string): void {
    const cbs = this.listeners.get(id);
    if (!cbs) return;
    const value = this.store.has(id) ? clone(this.store.get(id)!) : null;
    for (const cb of cbs) cb(value);
  }
}

function clone<T>(obj: T): T {
  return structuredClone(obj);
}
