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
    expect(logger.log).toHaveBeenCalledWith('server query surveys where surveyorCode == <redacted>: 0 doc(s)');
    expect(logger.log).toHaveBeenCalledWith('survey lookup by surveyorCode: not found (server)');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('reports a server failure and rejects rather than returning "not found"', async () => {
    const denied = Object.assign(new Error('denied'), { code: 'permission-denied' });
    getDocsFromServer.mockRejectedValue(denied);
    await expect(repo.findBySurveyorCode('abc123')).rejects.toBe(denied);
    expect(logger.error).toHaveBeenCalledWith(
      denied,
      'server read failed (surveys where surveyorCode == <redacted>): permission-denied',
    );
  });

  it('only breadcrumbs an offline failure, and rejects so callers can show a connection error', async () => {
    const offline = Object.assign(new Error('offline'), { code: 'unavailable' });
    getDocsFromServer.mockRejectedValue(offline);
    await expect(repo.findByAdminCode('abc123')).rejects.toBe(offline);
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith('server read offline: surveys where adminCode == <redacted>');
  });

  it('never logs the code itself', async () => {
    getDocsFromServer.mockResolvedValue({ ...emptySnap, metadata: { fromCache: false } });
    await repo.findByAdminCode('abc123');
    await repo.findBySurveyorCode('def456');
    const logged = JSON.stringify([logger.log.mock.calls, logger.error.mock.calls]);
    expect(logged).not.toContain('abc123');
    expect(logged).not.toContain('def456');
  });

  it('serves a cached match without asking the server', async () => {
    const doc = { id: 's1', data: () => ({ adminCode: 'abc123', surveyorCode: 'def456' }) };
    getDocsFromCache.mockResolvedValue({ empty: false, size: 1, docs: [doc], metadata: { fromCache: true } });
    const survey = await repo.findByAdminCode('abc123');
    expect(survey?.id).toBe('s1');
    expect(getDocsFromServer).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith('survey lookup by adminCode: found s1 (cache)');
  });
});
