import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { getDocFromCache, getDocFromServer } = vi.hoisted(() => ({
  getDocFromCache: vi.fn(),
  getDocFromServer: vi.fn(),
}));

vi.mock('@react-native-firebase/firestore', () => ({
  doc: vi.fn(() => ({ path: 'config/flags' })),
  getDocFromCache,
  getDocFromServer,
}));
vi.mock('../firebase-app', () => ({ getDb: vi.fn() }));

import { FirebaseAppFlags } from '../app-flags';

const denied = () => Object.assign(new Error('denied'), { code: 'firestore/permission-denied' });
const offline = () => Object.assign(new Error('offline'), { code: 'firestore/unavailable' });
const flags = (data: Record<string, unknown>) => ({ exists: () => true, data: () => data });

describe('FirebaseAppFlags.refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getDocFromCache.mockReset().mockRejectedValue(offline());
    getDocFromServer.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Auth reports the new user a moment before Firestore sends requests as that
  // user, so the first read on a fresh install can go out signed out.
  it('tries again when the first read is refused just after signing in', async () => {
    getDocFromServer.mockRejectedValueOnce(denied()).mockResolvedValueOnce(flags({ legacyCodes: false }));
    const subject = new FirebaseAppFlags();

    const done = subject.refresh();
    await vi.runAllTimersAsync();
    await done;

    expect(subject.legacyCodes()).toBe(false);
    expect(getDocFromServer).toHaveBeenCalledTimes(2);
  });

  it('gives up after a few refusals and keeps the defaults', async () => {
    getDocFromServer.mockRejectedValue(denied());
    const subject = new FirebaseAppFlags();

    const done = subject.refresh();
    await vi.runAllTimersAsync();
    await done;

    expect(subject.legacyCodes()).toBe(true);
    expect(getDocFromServer.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('does not retry when offline', async () => {
    getDocFromServer.mockRejectedValue(offline());
    const subject = new FirebaseAppFlags();

    const done = subject.refresh();
    await vi.runAllTimersAsync();
    await done;

    expect(getDocFromServer).toHaveBeenCalledTimes(1);
  });
});
