import { describe, it, expect, vi } from 'vitest';

vi.mock('@react-native-firebase/firestore', () => ({
  Timestamp: class {},
  getDocFromCache: vi.fn(),
  getDocFromServer: vi.fn(),
  getDocsFromCache: vi.fn(),
  getDocsFromServer: vi.fn(),
}));

import { queueWrite } from '../firestore-mapping';
import { onRejectedWrite } from '../write-failures';
import { setRepositoryLogger } from '../logger';

setRepositoryLogger({ log: () => {}, error: () => {} });

const refused = (code: string) => Promise.reject(Object.assign(new Error(code), { code }));
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('rejected queued writes', () => {
  it('tell listeners for that survey when the server refuses access', async () => {
    const s1 = vi.fn();
    const s2 = vi.fn();
    const stop1 = onRejectedWrite('s1', s1);
    const stop2 = onRejectedWrite('s2', s2);

    queueWrite(refused('firestore/permission-denied'), 'location.create l1', 's1');
    queueWrite(refused('not-found'), 'location.update l2', 's1');
    await settle();

    expect(s1).toHaveBeenCalledTimes(2);
    expect(s2).not.toHaveBeenCalled();
    stop1();
    stop2();
  });

  it('ignore other failures, writes without a survey, and stopped listeners', async () => {
    const listener = vi.fn();
    const stop = onRejectedWrite('s1', listener);
    queueWrite(refused('firestore/unavailable'), 'location.create l1', 's1');
    queueWrite(refused('firestore/permission-denied'), 'survey.join s1');
    await settle();
    stop();
    queueWrite(refused('firestore/permission-denied'), 'location.create l1', 's1');
    await settle();
    expect(listener).not.toHaveBeenCalled();
  });
});
