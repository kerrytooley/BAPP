import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { getDocFromCache } = vi.hoisted(() => ({ getDocFromCache: vi.fn() }));

vi.mock('@react-native-firebase/firestore', () => ({
  Timestamp: class {},
  getDocFromCache,
  getDocFromServer: vi.fn(),
  getDocsFromCache: vi.fn(),
  getDocsFromServer: vi.fn(),
}));

import { readOwnWrite } from '../firestore-mapping';

const ref = { path: 'surveys/s1' } as never;
const writtenAt = new Date('2025-06-01T20:00:00.000Z');
const snapAt = (updatedAt: Date) => ({ exists: () => true, data: () => ({ updatedAt }) });
const cacheMiss = () => Object.assign(new Error('not in cache'), { code: 'firestore/unavailable' });

describe('readOwnWrite', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getDocFromCache.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns immediately when the cache already holds the write', async () => {
    getDocFromCache.mockResolvedValue(snapAt(writtenAt));
    await expect(readOwnWrite(ref, writtenAt)).resolves.toMatchObject({ data: expect.any(Function) });
    expect(getDocFromCache).toHaveBeenCalledTimes(1);
  });

  it('waits out a cache miss when the read overtakes a create (Android)', async () => {
    getDocFromCache.mockRejectedValueOnce(cacheMiss()).mockResolvedValue(snapAt(writtenAt));
    const result = readOwnWrite(ref, writtenAt);
    await vi.runAllTimersAsync();
    expect((await result).data()?.updatedAt).toEqual(writtenAt);
    expect(getDocFromCache).toHaveBeenCalledTimes(2);
  });

  it('waits for the update rather than returning the stale doc', async () => {
    const stale = snapAt(new Date(writtenAt.getTime() - 60_000));
    getDocFromCache.mockResolvedValueOnce(stale).mockResolvedValue(snapAt(writtenAt));
    const result = readOwnWrite(ref, writtenAt);
    await vi.runAllTimersAsync();
    expect((await result).data()?.updatedAt).toEqual(writtenAt);
  });

  it('accepts a later write that superseded ours', async () => {
    getDocFromCache.mockResolvedValue(snapAt(new Date(writtenAt.getTime() + 5)));
    await expect(readOwnWrite(ref, writtenAt)).resolves.toBeDefined();
  });

  it('rethrows the cache miss if the write never lands', async () => {
    getDocFromCache.mockRejectedValue(cacheMiss());
    const result = readOwnWrite(ref, writtenAt);
    const assertion = expect(result).rejects.toThrow('not in cache');
    await vi.runAllTimersAsync();
    await assertion;
  });
});
