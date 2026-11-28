import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { getDocsFromCache, getDocsFromServer } = vi.hoisted(() => ({
  getDocsFromCache: vi.fn(),
  getDocsFromServer: vi.fn(),
}));

vi.mock('@react-native-firebase/firestore', () => ({
  Timestamp: class {},
  collection: vi.fn(),
  doc: vi.fn(() => ({})),
  getDocFromCache: vi.fn(),
  getDocFromServer: vi.fn(),
  getDocsFromCache,
  getDocsFromServer,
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
import { setRepositoryLogger } from '../../config/logger';

const emptySnap = { empty: true, size: 0, docs: [], metadata: { fromCache: true } };

describe('FirebaseSurveyRepository lookup logging', () => {
  const repo = new FirebaseSurveyRepository();
  const logger = { log: vi.fn(), error: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    setRepositoryLogger(logger);
    getDocsFromCache.mockResolvedValue(emptySnap);
  });
  afterEach(() => setRepositoryLogger(null));

  it('logs a not-found surveyor code lookup', async () => {
    getDocsFromServer.mockResolvedValue({ ...emptySnap, metadata: { fromCache: false } });
    await expect(repo.findBySurveyorCode('abc123')).resolves.toBeNull();
    expect(logger.log).toHaveBeenCalledWith('server query surveys where surveyorCode == "abc123": 0 doc(s)');
    expect(logger.log).toHaveBeenCalledWith('survey lookup by surveyorCode "abc123": not found (server)');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('reports a server failure that would otherwise look like "not found"', async () => {
    const denied = Object.assign(new Error('denied'), { code: 'permission-denied' });
    getDocsFromServer.mockRejectedValue(denied);
    await expect(repo.findBySurveyorCode('abc123')).resolves.toBeNull();
    expect(logger.error).toHaveBeenCalledWith(
      denied,
      'server read failed (surveys where surveyorCode == "abc123"): permission-denied',
    );
  });

  it('only breadcrumbs an offline failure', async () => {
    getDocsFromServer.mockRejectedValue(Object.assign(new Error('offline'), { code: 'unavailable' }));
    await repo.findBySurveyorCode('abc123');
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith('server read offline: surveys where surveyorCode == "abc123"');
  });
});
