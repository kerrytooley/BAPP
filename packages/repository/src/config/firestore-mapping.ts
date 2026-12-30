// Shared Firestore read/write mapping helpers used by every Firebase repository.
//
// Three concerns the domain must not see:
//  - Date ↔ Firestore Timestamp conversion. We write JS Dates directly (the SDK
//    stores them as Timestamps) and convert Timestamps back to Dates on read.
//  - `undefined` is not a valid Firestore value; strip it before writing.
//  - Offline-first writes: native Firestore write promises only resolve after a
//    server round-trip, so awaiting them hangs indefinitely while offline. The
//    mutation is applied to the local SQLite cache synchronously regardless, so
//    repositories fire the write (see `queueWrite`) and read the result back
//    from cache. See FIREBASE_ARCHITECTURE.md §Offline persistence.

import {
  Timestamp,
  getDocFromCache,
  getDocFromServer,
  getDocsFromCache,
  getDocsFromServer,
  type FirebaseFirestoreTypes,
} from '@react-native-firebase/firestore';
import { describeError, repoError, repoLog } from './logger';
import { reportRejectedWrite } from './write-failures';

/** Convert a Firestore Timestamp (or Date/null) read back from a document to a Date | null. */
export function toDateOrNull(value: unknown): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return value;
  if (value instanceof Timestamp) return value.toDate();
  // Be defensive: RNFB hands back Timestamp instances, but duck-type just in case.
  if (typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

/**
 * Convert a required timestamp field (createdAt/updatedAt). We write these as
 * client-side `Date`s (see `nowTimestamp`) rather than `serverTimestamp()`, so a
 * document read back from cache immediately after a local write already carries a
 * real value — never the null-until-server-ack that would surface as 1970. The
 * epoch fallback is kept only as a defensive last resort for malformed documents.
 */
export function toDateRequired(value: unknown): Date {
  return toDateOrNull(value) ?? new Date(0);
}

/**
 * The timestamp value to write for createdAt/updatedAt.
 *
 * Deliberately a client-side `Date`, NOT `serverTimestamp()`. This app is
 * offline-first: surveys are recorded in the field with no connectivity, and the
 * write may not reach the server for hours. A server timestamp would (a) read
 * back as null → 1970 from the local cache until acknowledged, corrupting
 * ordering and UI during normal offline use, and (b) record the far-later sync
 * time rather than when the surveyor actually made the entry. The client clock is
 * the correct authority here, and this matches the in-memory reference repository.
 */
export function nowTimestamp(): Date {
  return new Date();
}

/**
 * Fire a Firestore write without blocking the domain result on server
 * acknowledgement. The native SDK applies the mutation to the local cache
 * synchronously and queues it for sync, but the returned promise does not resolve
 * until the server acknowledges — which never happens while offline. Callers must
 * therefore read their result back from cache rather than awaiting this promise.
 *
 * We retain the promise only to surface eventual sync failures (a rejection means
 * the server ultimately refused the write, e.g. rules), logged for diagnosis. We
 * never make the domain operation wait on it.
 */
export function queueWrite(write: Promise<unknown>, context: string, surveyId?: string): void {
  repoLog(`write queued: ${context}`);
  if (surveyId) notifyLocalWrite(surveyId);
  void write.catch((error) => {
    repoError(error, `queued write failed to sync (${context}): ${describeError(error)}`);
    if (surveyId) reportRejectedWrite(surveyId, error);
  });
}

const OWN_WRITE_TIMEOUT_MS = 2_000;
const OWN_WRITE_POLL_MS = 20;

/**
 * Read back a write we just queued, from the local cache.
 *
 * The SDK applies a mutation to the cache before acknowledging it, but RNFB
 * dispatches each call to the native SDK separately — on Android on a thread
 * pool — so a `getDocFromCache` issued straight after `setDoc`/`updateDoc` can
 * run first. A create then misses (`firestore/unavailable`) and an update reads
 * the stale doc. So poll the cache until the doc carries this write's
 * `updatedAt` stamp (or a later one); every repository write sets it.
 */
export async function readOwnWrite(
  ref: FirebaseFirestoreTypes.DocumentReference,
  writtenAt: Date,
): Promise<FirebaseFirestoreTypes.DocumentSnapshot> {
  const deadline = Date.now() + OWN_WRITE_TIMEOUT_MS;
  for (;;) {
    let snap: FirebaseFirestoreTypes.DocumentSnapshot | null = null;
    let failure: unknown;
    try {
      snap = await getDocFromCache(ref);
    } catch (error) {
      failure = error;
    }
    const stamp = snap?.exists() ? toDateOrNull(snap.data()?.updatedAt) : null;
    if (stamp && stamp.getTime() >= writtenAt.getTime()) return snap!;
    if (Date.now() >= deadline) {
      if (snap?.exists()) {
        repoLog(`read-own-write timed out for ${ref.path}; returning cached doc`);
        return snap;
      }
      throw failure ?? new Error(`write to ${ref.path} not found in cache`);
    }
    await new Promise((resolve) => setTimeout(resolve, OWN_WRITE_POLL_MS));
  }
}

/** Server read failed. Offline (`unavailable`) is routine for this app, so it's
 *  only a breadcrumb; anything else (e.g. `permission-denied`) is reported. */
function reportServerReadFailure(error: unknown, label: string): void {
  const reason = describeError(error);
  if (reason === 'unavailable') {
    repoLog(`server read offline: ${label}`);
  } else {
    repoError(error, `server read failed (${label}): ${reason}`);
  }
}

/**
 * Cache-first single-doc read: return the locally-cached doc (instant,
 * offline-safe, reflects pending writes); on a cache miss — or a cached
 * "doesn't exist" — fall back to the server (resolves online; offline it returns
 * the cached "doesn't exist" if there is one, otherwise rejects fast).
 *
 * Default-source reads (`getDoc`) try the network first while offline, which is
 * slow and can fail — this flips that ordering so a read-your-own-write is
 * served straight from the local cache.
 */
export async function getDocCacheFirst(
  ref: FirebaseFirestoreTypes.DocumentReference,
): Promise<FirebaseFirestoreTypes.DocumentSnapshot> {
  const cached = await getDocFromCache(ref).catch(() => null);
  // A cached "doesn't exist" can be stale (e.g. a listener saw the doc before the
  // creator's write synced), so only trust the cache when it has the doc.
  if (cached?.exists()) return cached;
  try {
    const snap = await getDocFromServer(ref);
    repoLog(`server read ${ref.path}: ${snap.exists() ? 'found' : 'not found'}`);
    return snap;
  } catch (error) {
    if (cached) return cached;
    reportServerReadFailure(error, ref.path);
    throw error;
  }
}

// Surveys created on this device whose create batch the server hasn't confirmed
// yet. Kept in memory only: after a restart, reads fall back to the server as before.
const unconfirmedCreates = new Set<string>();

export function markUnconfirmedCreate(surveyId: string): void {
  unconfirmedCreates.add(surveyId);
}

export function clearUnconfirmedCreate(surveyId: string): void {
  unconfirmedCreates.delete(surveyId);
  createSettled.fire(surveyId);
}

export function isUnconfirmedCreate(surveyId: string): boolean {
  return unconfirmedCreates.has(surveyId);
}

/** Callbacks keyed by survey id. */
function keyedSignal() {
  const callbacks = new Map<string, Set<() => void>>();
  return {
    on(surveyId: string, callback: () => void): () => void {
      const set = callbacks.get(surveyId) ?? new Set<() => void>();
      callbacks.set(surveyId, set);
      set.add(callback);
      return () => { set.delete(callback); if (!set.size) callbacks.delete(surveyId); };
    },
    fire(surveyId: string): void {
      for (const callback of [...(callbacks.get(surveyId) ?? [])]) callback();
    },
  };
}

const createSettled = keyedSignal();
const localWrite = keyedSignal();

/** Called once this device's create of the survey is confirmed or has failed. */
export function onCreateSettled(surveyId: string, callback: () => void): () => void {
  return createSettled.on(surveyId, callback);
}

/** Called each time this device queues a write to the survey or its children. */
export function onLocalWrite(surveyId: string, callback: () => void): () => void {
  return localWrite.on(surveyId, callback);
}

export function notifyLocalWrite(surveyId: string): void {
  localWrite.fire(surveyId);
}

/**
 * Cache-first query read: return cached matches if any; otherwise try the server
 * for freshness (online). If the server read fails, fall back to the (empty)
 * cache result rather than hanging or throwing, unless `fallbackToCache` is
 * false, in which case the error is re-thrown. Use that for lookups where "no
 * match" and "couldn't check" need different handling (e.g. join codes).
 */
export async function getDocsCacheFirst(
  query: FirebaseFirestoreTypes.Query,
  label = 'query',
  { fallbackToCache = true, surveyId }: { fallbackToCache?: boolean; surveyId?: string } = {},
): Promise<FirebaseFirestoreTypes.QuerySnapshot> {
  const cached = await getDocsFromCache(query).catch(() => null);
  if (cached && !cached.empty) return cached;
  // A survey this device created that the server hasn't confirmed: nobody else
  // can have added to it, so an empty cache is the true answer. (The server
  // would refuse anyway: the rules can't read a survey that isn't there yet.)
  if (cached && surveyId && isUnconfirmedCreate(surveyId)) return cached;
  try {
    const snap = await getDocsFromServer(query);
    repoLog(`server query ${label}: ${snap.size} doc(s)`);
    return snap;
  } catch (error) {
    // Falling back to the (empty) cache makes a failed lookup look like "no
    // match", so record why the server read failed.
    reportServerReadFailure(error, label);
    if (!fallbackToCache) throw error;
    return cached ?? (await getDocsFromCache(query));
  }
}

/** Recursively drop `undefined` values (invalid in Firestore) while preserving
 *  nulls. Undefined array elements are filtered out entirely — Firestore rejects
 *  a write containing `undefined` anywhere, including inside arrays. */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((v) => v !== undefined)
      .map((v) => stripUndefined(v)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}
