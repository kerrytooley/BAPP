import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getDocFromCache, getDocFromServer } = vi.hoisted(() => ({
  getDocFromCache: vi.fn(),
  getDocFromServer: vi.fn(),
}));

vi.mock('@react-native-firebase/firestore', () => ({
  Timestamp: class {},
  collection: vi.fn(),
  doc: vi.fn(() => ({})),
  getDocFromCache,
  getDocFromServer,
  getDocsFromCache: vi.fn(),
  getDocsFromServer: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  onSnapshot: vi.fn(),
}));
vi.mock('../../config/firebase-app', () => ({ getDb: vi.fn(() => ({})) }));

import { FirebaseSurveyRepository } from '../firebase-survey-repository';

function snapOf(data: Record<string, unknown>) {
  return { id: 'survey-1', exists: () => true, data: () => data };
}

describe('FirebaseSurveyRepository weather mapping', () => {
  const repo = new FirebaseSurveyRepository();

  beforeEach(() => getDocFromCache.mockReset());

  it('maps missing or null weather to null, matching the domain default', async () => {
    getDocFromCache.mockResolvedValue(snapOf({ endWeather: null }));
    const survey = await repo.findById('survey-1');
    expect(survey?.startWeather).toBeNull();
    expect(survey?.endWeather).toBeNull();
  });

  it('passes recorded weather through unchanged', async () => {
    const weather = { temperature: '12', cloudCover: '50', humidity: '70', wind: '3', rain: 'Dry' };
    getDocFromCache.mockResolvedValue(snapOf({ startWeather: weather }));
    const survey = await repo.findById('survey-1');
    expect(survey?.startWeather).toEqual(weather);
    expect(survey?.endWeather).toBeNull();
  });
});

describe('FirebaseSurveyRepository site pin mapping', () => {
  const repo = new FirebaseSurveyRepository();

  beforeEach(() => getDocFromCache.mockReset());

  it('reads a saved pin', async () => {
    const sitePin = { latitude: 51.4545, longitude: -2.5879 };
    getDocFromCache.mockResolvedValue(snapOf({ sitePin }));
    expect((await repo.findById('survey-1'))?.sitePin).toEqual(sitePin);
  });

  it('reads a survey made before pins existed as having none', async () => {
    getDocFromCache.mockResolvedValue(snapOf({ name: 'Older survey' }));
    expect((await repo.findById('survey-1'))?.sitePin).toBeNull();
  });
});

describe('FirebaseSurveyRepository project mapping', () => {
  it.each([
    ['a linked survey', { projectId: 'p1' }, 'p1'],
    ['a survey made before visits existed', {}, null],
  ])('reads %s', async (_case, data, projectId) => {
    getDocFromCache.mockResolvedValue(snapOf(data));
    expect((await new FirebaseSurveyRepository().findById('survey-1'))?.projectId).toBe(projectId);
  });
});

describe('FirebaseSurveyRepository.findById cache fallback', () => {
  const repo = new FirebaseSurveyRepository();
  const missing = { id: 'survey-1', exists: () => false, data: () => undefined };

  beforeEach(() => {
    getDocFromCache.mockReset();
    getDocFromServer.mockReset();
  });

  it('checks the server when the cache holds a stale "does not exist"', async () => {
    getDocFromCache.mockResolvedValue(missing);
    getDocFromServer.mockResolvedValue(snapOf({ name: 'Dusk' }));
    const survey = await repo.findById('survey-1');
    expect(survey?.name).toBe('Dusk');
  });

  it('returns null offline when the cache says the survey does not exist', async () => {
    getDocFromCache.mockResolvedValue(missing);
    getDocFromServer.mockRejectedValue(Object.assign(new Error('offline'), { code: 'unavailable' }));
    await expect(repo.findById('survey-1')).resolves.toBeNull();
  });
});
