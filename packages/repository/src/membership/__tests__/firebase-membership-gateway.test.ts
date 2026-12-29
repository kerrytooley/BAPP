import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { getDocFromServer, getDocsFromServer } = vi.hoisted(() => ({
  getDocFromServer: vi.fn(),
  getDocsFromServer: vi.fn(),
}));

vi.mock('@react-native-firebase/firestore', () => ({
  Timestamp: class {},
  arrayRemove: vi.fn(),
  arrayUnion: vi.fn(),
  collection: vi.fn(),
  doc: vi.fn((_db: unknown, ...path: string[]) => ({ path: path.join('/') })),
  getDocFromServer,
  getDocsFromServer,
  limit: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  writeBatch: vi.fn(),
}));
vi.mock('@react-native-firebase/auth', () => ({ onAuthStateChanged: vi.fn() }));
vi.mock('../../config/firebase-app', () => ({
  getDb: vi.fn(() => ({})),
  getFirebaseAuth: vi.fn(() => ({ currentUser: { uid: 'u1' } })),
}));

import { FirebaseMembershipGateway } from '../firebase-membership-gateway';
import { setRepositoryLogger } from '../../config/logger';

const missing = { exists: () => false, data: () => undefined };
const found = (data: Record<string, unknown>) => ({ exists: () => true, data: () => data });
const noMatch = { empty: true, docs: [] };

describe('FirebaseMembershipGateway.lookup', () => {
  const logger = { log: vi.fn(), error: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    setRepositoryLogger(logger);
  });
  afterEach(() => setRepositoryLogger(null));

  it('resolves a code through joinCodes', async () => {
    getDocFromServer.mockResolvedValue(found({ surveyId: 's1', role: 'surveyor' }));
    await expect(new FirebaseMembershipGateway().lookup('abc123')).resolves.toEqual({ surveyId: 's1', role: 'surveyor' });
    expect(getDocsFromServer).not.toHaveBeenCalled();
  });

  it('falls back to the survey documents for 1.0 surveys while the legacy flag is on', async () => {
    getDocFromServer.mockResolvedValue(missing);
    getDocsFromServer.mockResolvedValueOnce(noMatch).mockResolvedValueOnce({ empty: false, docs: [{ id: 'old' }] });
    await expect(new FirebaseMembershipGateway().lookup('abc123')).resolves.toEqual({ surveyId: 'old', role: 'surveyor' });
  });

  it('skips the fallback once the legacy flag is off', async () => {
    getDocFromServer.mockResolvedValue(missing);
    await expect(new FirebaseMembershipGateway({ legacyLookup: () => false }).lookup('abc123')).resolves.toBeNull();
    expect(getDocsFromServer).not.toHaveBeenCalled();
  });

  it('treats a refused legacy query (membership rules) as no match', async () => {
    getDocFromServer.mockResolvedValue(missing);
    getDocsFromServer.mockRejectedValue(Object.assign(new Error('denied'), { code: 'firestore/permission-denied' }));
    await expect(new FirebaseMembershipGateway().lookup('abc123')).resolves.toBeNull();
  });

  it('rejects offline, so callers can tell "couldn\'t check" from "no such code"', async () => {
    const offline = Object.assign(new Error('offline'), { code: 'firestore/unavailable' });
    getDocFromServer.mockRejectedValue(offline);
    await expect(new FirebaseMembershipGateway().lookup('abc123')).rejects.toBe(offline);
  });

  it("gives up after a few seconds when the server doesn't answer (no signal), as couldn't check", async () => {
    vi.useFakeTimers();
    try {
      getDocFromServer.mockReturnValue(new Promise(() => {}));
      const result = new FirebaseMembershipGateway({ lookupTimeoutMs: 8_000 }).lookup('abc123');
      const settled = expect(result).rejects.toMatchObject({ code: 'unavailable' });
      await vi.advanceTimersByTimeAsync(8_000);
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });

  it('times out the 1.0 fallback too', async () => {
    vi.useFakeTimers();
    try {
      getDocFromServer.mockResolvedValue(missing);
      getDocsFromServer.mockReturnValue(new Promise(() => {}));
      const result = new FirebaseMembershipGateway({ lookupTimeoutMs: 8_000 }).lookup('abc123');
      const settled = expect(result).rejects.toMatchObject({ code: 'unavailable' });
      await vi.advanceTimersByTimeAsync(8_000);
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });

  it('never logs the code itself', async () => {
    getDocFromServer.mockResolvedValueOnce(found({ surveyId: 's1', role: 'admin' })).mockResolvedValue(missing);
    getDocsFromServer.mockResolvedValue(noMatch);
    const gateway = new FirebaseMembershipGateway();
    await gateway.lookup('abc123');
    await gateway.lookup('def456');
    const logged = JSON.stringify([logger.log.mock.calls, logger.error.mock.calls]);
    expect(logged).not.toContain('abc123');
    expect(logged).not.toContain('def456');
    expect(logger.log).toHaveBeenCalledWith('code lookup: found s1');
    expect(logger.log).toHaveBeenCalledWith('code lookup: not found');
  });
});
