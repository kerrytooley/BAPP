import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory stand-in for expo-file-system: path → base64/text contents.
const { files, uploads, remote, writes } = vi.hoisted(() => ({
  writes: { landed: undefined as undefined | (() => void) },
  files: new Map<string, string>(),
  remote: new Set<string>(),
  uploads: [] as { reference: string; finish: () => Promise<void>; fail: (code?: string) => Promise<void> }[],
}));

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  documentDirectory: 'file:///docs/',
  EncodingType: { Base64: 'base64' },
  makeDirectoryAsync: vi.fn(async () => undefined),
  writeAsStringAsync: vi.fn(async (path: string, contents: string) => {
    files.set(path, contents);
  }),
  readAsStringAsync: vi.fn(async (path: string) => {
    const contents = files.get(path);
    if (contents === undefined) throw new Error(`ENOENT ${path}`);
    return contents;
  }),
  getInfoAsync: vi.fn(async (path: string) => ({ exists: files.has(path), uri: path })),
  copyAsync: vi.fn(async ({ from, to }: { from: string; to: string }) => {
    const contents = files.get(from);
    if (contents === undefined) throw new Error(`ENOENT ${from}`);
    files.set(to, contents);
  }),
  deleteAsync: vi.fn(async (path: string) => {
    const dir = path.endsWith('/') ? path : `${path}/`;
    for (const key of [...files.keys()]) if (key === path || key.startsWith(dir)) files.delete(key);
  }),
}));

vi.mock('expo-file-system', () => ({
  File: class {
    constructor(readonly uri: string) {}
    async write(content: ArrayBuffer) {
      files.set(this.uri, new TextDecoder().decode(content));
    }
  },
}));

vi.mock('@react-native-firebase/storage', () => ({
  ref: vi.fn((_storage: unknown, reference: string) => reference),
  uploadBytesResumable: vi.fn((reference: string) => {
    let resolve!: () => void;
    let reject!: (e: Error) => void;
    const done = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const flush = () => new Promise<void>((res) => setTimeout(res, 0));
    uploads.push({
      reference,
      finish: async () => { resolve(); await flush(); },
      fail: async (code) => { reject(Object.assign(new Error('offline'), code ? { code } : {})); await flush(); },
    });
    return { on: vi.fn(), then: done.then.bind(done) };
  }),
  getDownloadURL: vi.fn(),
  deleteObject: vi.fn(async (reference: string) => {
    remote.delete(reference);
  }),
  // A tiny Storage tree: lists one level (items + sub-prefixes) under a prefix.
  listAll: vi.fn(async (prefix: string) => {
    const base = prefix.endsWith('/') ? prefix : `${prefix}/`;
    const items = new Set<string>();
    const prefixes = new Set<string>();
    for (const r of remote) {
      if (!r.startsWith(base)) continue;
      const rest = r.slice(base.length);
      if (rest.includes('/')) prefixes.add(base + rest.split('/')[0]);
      else items.add(r);
    }
    return { items: [...items], prefixes: [...prefixes] };
  }),
}));

vi.mock('@react-native-firebase/firestore', () => ({
  waitForPendingWrites: vi.fn(() => new Promise<void>((res) => { writes.landed = res; })),
}));

vi.mock('../../config/firebase-app', () => ({ getDb: vi.fn(() => ({})), getFirebaseStorage: vi.fn(() => ({})) }));

import { getDownloadURL } from '@react-native-firebase/storage';
import { FirebaseMediaRepository } from '../firebase-media-repository';

const REF = 'locations/loc-1/front.jpg';
const CACHE_COPY = `file:///cache/bapp-media/${REF}`;
const DURABLE_COPY = `file:///docs/bapp-pending-uploads/${REF}`;
const MANIFEST = 'file:///docs/bapp-pending-uploads/manifest.json';
const LEGACY_MANIFEST = 'file:///cache/bapp-media/.pending-uploads.json';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

const settle = () => new Promise((res) => setTimeout(res, 0));
const manifest = () => JSON.parse(files.get(MANIFEST) ?? '{}') as Record<string, unknown>;

beforeEach(() => {
  files.clear();
  remote.clear();
  uploads.length = 0;
});

describe('FirebaseMediaRepository pending uploads', () => {
  it('keeps a durable copy outside the cache until the upload reaches Storage', async () => {
    const repo = new FirebaseMediaRepository();
    await repo.upload(REF, JPEG);
    await settle();

    expect(files.has(CACHE_COPY)).toBe(true);
    expect(files.has(DURABLE_COPY)).toBe(true);
    expect(manifest()).toHaveProperty([REF]);

    await uploads[0].finish();
    await settle();

    expect(files.has(DURABLE_COPY)).toBe(false);
    expect(manifest()).not.toHaveProperty([REF]);
    expect(files.has(CACHE_COPY)).toBe(true); // display copy stays
  });

  it('survives the OS evicting the cache: resumes from the durable copy and restores the display copy', async () => {
    await new FirebaseMediaRepository().upload(REF, JPEG);
    await uploads[0].fail();
    await new FirebaseMediaRepository().clearCache(); // stands in for OS eviction of cacheDirectory
    expect(files.has(CACHE_COPY)).toBe(false);

    await new FirebaseMediaRepository().resumePendingUploads();

    expect(uploads.map((u) => u.reference)).toEqual([REF, REF]);
    expect(files.has(CACHE_COPY)).toBe(true);
    expect(manifest()).toHaveProperty([REF]);
  });

  it('sends an upload again once the new survey it belongs to has synced', async () => {
    await new FirebaseMediaRepository().upload(REF, JPEG);
    await uploads[0].fail('storage/unauthorized');
    expect(uploads).toHaveLength(1);

    writes.landed!();
    await settle();
    expect(uploads.map((u) => u.reference)).toEqual([REF, REF]);

    await uploads[1].finish();
    await settle();
    expect(manifest()).not.toHaveProperty([REF]);
  });

  it('keeps an upload refused twice for the next launch', async () => {
    await new FirebaseMediaRepository().upload(REF, JPEG);
    await uploads[0].fail('storage/unauthorized');
    writes.landed!();
    await settle();
    await uploads[1].fail('storage/unauthorized');

    expect(uploads).toHaveLength(2);
    expect(manifest()).toHaveProperty([REF]);
  });

  it('does not send an image again that was deleted while waiting', async () => {
    const repo = new FirebaseMediaRepository();
    await repo.upload(REF, JPEG);
    await uploads[0].fail('storage/unauthorized');
    await repo.delete(REF);
    writes.landed!();
    await settle();

    expect(uploads).toHaveLength(1);
  });

  it('prunes manifest entries whose durable copy is gone', async () => {
    files.set(MANIFEST, JSON.stringify({ [REF]: { contentType: 'image/jpeg' } }));
    await new FirebaseMediaRepository().resumePendingUploads();
    await settle();

    expect(uploads).toHaveLength(0);
    expect(manifest()).not.toHaveProperty([REF]);
  });

  it('adopts uploads queued by an older build under the cache directory', async () => {
    files.set(CACHE_COPY, 'base64bytes');
    files.set(LEGACY_MANIFEST, JSON.stringify({ [REF]: { contentType: 'image/jpeg' } }));

    await new FirebaseMediaRepository().resumePendingUploads();

    expect(files.has(LEGACY_MANIFEST)).toBe(false);
    expect(files.get(DURABLE_COPY)).toBe('base64bytes');
    expect(uploads.map((u) => u.reference)).toEqual([REF]);
  });

  it('delete removes the durable copy so the upload is not resurrected', async () => {
    const repo = new FirebaseMediaRepository();
    await repo.upload(REF, JPEG);
    await settle();

    await repo.delete(REF);

    expect(files.has(DURABLE_COPY)).toBe(false);
    expect(manifest()).not.toHaveProperty([REF]);
  });
});

describe('FirebaseMediaRepository downloads', () => {
  it('downloads a cache miss once, then serves it from the cache', async () => {
    vi.mocked(getDownloadURL).mockResolvedValue('https://storage.example/front.jpg');
    const fetchMock = vi.fn(async () => new Response('image-bytes'));
    vi.stubGlobal('fetch', fetchMock);
    const repo = new FirebaseMediaRepository();

    const [first, concurrent] = await Promise.all([repo.getDownloadUrl(REF), repo.getDownloadUrl(REF)]);
    const cached = await repo.getDownloadUrl(REF);

    expect(first).toBe(CACHE_COPY);
    expect(concurrent).toBe(CACHE_COPY);
    expect(cached).toBe(CACHE_COPY);
    expect(files.get(CACHE_COPY)).toBe('image-bytes');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('https://storage.example/front.jpg');
    vi.unstubAllGlobals();
  });

  it('rejects without caching when the download fails', async () => {
    vi.mocked(getDownloadURL).mockResolvedValue('https://storage.example/front.jpg');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));

    await expect(new FirebaseMediaRepository().getDownloadUrl(REF)).rejects.toThrow('status 404');
    expect(files.has(CACHE_COPY)).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('FirebaseMediaRepository.read', () => {
  it('returns the bytes of an image saved on this phone, without the network', async () => {
    vi.mocked(getDownloadURL).mockClear();
    const repo = new FirebaseMediaRepository();
    await repo.upload(REF, JPEG);

    expect(await repo.read(REF)).toEqual(JPEG);
    expect(getDownloadURL).not.toHaveBeenCalled();
  });

  it('downloads an image not on this phone', async () => {
    vi.mocked(getDownloadURL).mockResolvedValue('https://storage.example/front.jpg');
    // The fake file system keeps contents as base64 text.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('/9j/4A==')));

    expect(await new FirebaseMediaRepository().read(REF)).toEqual(JPEG);
    vi.unstubAllGlobals();
  });

  it('rejects when the image is neither saved nor reachable', async () => {
    vi.mocked(getDownloadURL).mockRejectedValue(new Error('offline'));
    await expect(new FirebaseMediaRepository().read(REF)).rejects.toThrow('offline');
  });
});

describe('FirebaseMediaRepository.deleteAll', () => {
  it("deletes every object under the prefix, at any depth, and nothing else", async () => {
    for (const r of [
      'surveys/s1/boundary/a/source.pdf',
      'surveys/s1/boundary/a/render.png',
      'surveys/s1/locations/l1/front/b/source.jpg',
      'surveys/s10/boundary/c/source.pdf',
      'surveys/s2/boundary/d/source.pdf',
    ]) remote.add(r);
    await new FirebaseMediaRepository().deleteAll('surveys/s1/');
    expect([...remote].sort()).toEqual(['surveys/s10/boundary/c/source.pdf', 'surveys/s2/boundary/d/source.pdf']);
  });

  it("drops the survey's unsent uploads and cached copies, so they can't come back", async () => {
    const repo = new FirebaseMediaRepository();
    const ref = 'surveys/s1/locations/l1/front/x/source.jpg';
    await repo.upload(ref, JPEG);
    await settle();
    expect(manifest()).toHaveProperty([ref]);

    await repo.deleteAll('surveys/s1/');
    expect(manifest()).not.toHaveProperty([ref]);
    expect(files.has(`file:///docs/bapp-pending-uploads/${ref}`)).toBe(false);
    expect(files.has(`file:///cache/bapp-media/${ref}`)).toBe(false);
  });

  it('rejects when Storage cannot be listed (e.g. offline), rather than reporting success', async () => {
    const { listAll } = await import('@react-native-firebase/storage');
    vi.mocked(listAll).mockRejectedValueOnce(Object.assign(new Error('offline'), { code: 'storage/retry-limit-exceeded' }));
    await expect(new FirebaseMediaRepository().deleteAll('surveys/s1/')).rejects.toThrow('offline');
  });

  it('refuses a prefix outside one survey', async () => {
    await expect(new FirebaseMediaRepository().deleteAll('surveys/')).rejects.toThrow(/prefix/);
    await expect(new FirebaseMediaRepository().deleteAll('')).rejects.toThrow(/prefix/);
  });
});
