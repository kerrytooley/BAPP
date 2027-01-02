import {
  applySurveyDefaults,
  compareSurveyors,
  generateSurveyCode,
  randomHex,
  ConnectionRequiredError,
  type Survey,
  type SurveyCodes,
  type CreateSurveyInput,
  type UpdateSurveyInput,
  type SurveyRepository,
  type SurveyContext,
  type Unsubscribe,
} from '@bapp/domain';
import {
  collection,
  doc,
  getDocFromCache,
  getDocFromServer,
  getDocsFromCache,
  getDocsFromServer,
  updateDoc,
  onSnapshot,
  waitForPendingWrites,
  writeBatch,
  type FirebaseFirestoreTypes,
} from '@react-native-firebase/firestore';
import { getDb, getFirebaseAuth } from '../config/firebase-app';
import {
  toDateOrNull,
  toDateRequired,
  stripUndefined,
  nowTimestamp,
  queueWrite,
  getDocCacheFirst,
  getDocsCacheFirst,
  markUnconfirmedCreate,
  clearUnconfirmedCreate,
  isUnconfirmedCreate,
  onCreateSettled,
  onLocalWrite,
  readOwnWrite,
} from '../config/firestore-mapping';
import { describeError, errorCode, repoError, repoLog } from '../config/logger';
import { surveyIdFor } from '../config/survey-id';
import { isLostAccess, onRejectedWrite } from '../config/write-failures';
import { fromLocationDoc } from '../locations/firebase-location-repository';
import { fromSurveyorDoc } from '../surveyors/firebase-surveyor-repository';
import { fromObservationDoc } from '../observations/firebase-observation-repository';

const COLLECTION = 'surveys';
/** Child subcollections deleted with their survey (Firestore doesn't cascade). */
const SUBCOLLECTIONS = ['locations', 'surveyors', 'observations'] as const;
/** Firestore's limit is 500 writes per batch. */
const BATCH_LIMIT = 450;
/** How many times a survey created offline is re-sent with fresh codes when its codes turn out to be taken. */
const MAX_CODE_RETRIES = 3;

function fromSurveyDoc(snap: FirebaseFirestoreTypes.DocumentSnapshot): Survey {
  const d = (snap.data() ?? {}) as FirebaseFirestoreTypes.DocumentData;
  return {
    id: snap.id,
    projectId: d.projectId ?? null,
    name: d.name ?? null,
    postcode: d.postcode ?? null,
    sitePin: d.sitePin ?? null,
    date: toDateOrNull(d.date),
    sunsetTime: toDateOrNull(d.sunsetTime),
    startTime: toDateOrNull(d.startTime),
    endTime: toDateOrNull(d.endTime),
    boundary: d.boundary ?? null,
    status: d.status ?? 'draft',
    startWeather: d.startWeather ?? null,
    endWeather: d.endWeather ?? null,
    data: d.data ?? {},
    expiresAt: toDateOrNull(d.expiresAt),
    memberUids: Array.isArray(d.memberUids) ? d.memberUids : [],
    adminUids: Array.isArray(d.adminUids) ? d.adminUids : [],
    termsVersion: d.termsVersion ?? null,
    termsAcceptedAt: toDateOrNull(d.termsAcceptedAt),
    createdAt: toDateRequired(d.createdAt),
    updatedAt: toDateRequired(d.updatedAt),
  };
}

export interface FirebaseSurveyRepositoryOptions {
  /**
   * Also write the codes onto the survey document, where 1.0 looks for them.
   * On while 1.0 is still in use (Remote Config `legacy_code_lookup`); off from
   * the switch-over, when the fields are stripped.
   */
  legacyCodeFields?: () => boolean;
}

export class FirebaseSurveyRepository implements SurveyRepository {
  private readonly legacyCodeFields: () => boolean;

  constructor({ legacyCodeFields = () => true }: FirebaseSurveyRepositoryOptions = {}) {
    this.legacyCodeFields = legacyCodeFields;
  }

  /**
   * One atomic batch: the survey (with this device as its first member and
   * admin), its codes, and the two joinCodes lookups. Queued, not awaited, so it
   * works offline. The id is bound to the creator (see survey-id.ts).
   *
   * Codes chosen offline aren't checked; if one is already taken the server
   * rejects the whole batch when it syncs, and it's re-sent with fresh codes.
   */
  async create(input: CreateSurveyInput): Promise<Survey> {
    const uid = getFirebaseAuth().currentUser?.uid;
    if (!uid) throw new Error('survey.create needs a signed-in device');
    const nonce = randomHex(16);
    const ref = doc(getDb(), COLLECTION, surveyIdFor(uid, nonce));
    const now = nowTimestamp();
    const fields = {
      ...stripUndefined(applySurveyDefaults(input)),
      memberUids: [uid],
      adminUids: [uid],
      createdBy: uid,
      sidNonce: nonce,
      createdAt: now,
      updatedAt: now,
    };
    this.sendCreate(ref, fields, input.codes, input.expiresAt, 0);
    return fromSurveyDoc(await readOwnWrite(ref, now));
  }

  private sendCreate(
    ref: FirebaseFirestoreTypes.DocumentReference,
    fields: Record<string, unknown>,
    codes: SurveyCodes,
    expiresAt: Date,
    attempt: number,
  ): void {
    const db = getDb();
    const batch = writeBatch(db);
    batch.set(ref, { ...fields, ...(this.legacyCodeFields() ? codes : {}) });
    batch.set(doc(db, COLLECTION, ref.id, 'private', 'codes'), { ...codes, expiresAt });
    batch.set(doc(db, 'joinCodes', codes.adminCode), { surveyId: ref.id, role: 'admin', expiresAt });
    batch.set(doc(db, 'joinCodes', codes.surveyorCode), { surveyId: ref.id, role: 'surveyor', expiresAt });
    repoLog(`write queued: survey.create ${ref.id}${attempt ? ` (retry ${attempt})` : ''}`);
    markUnconfirmedCreate(ref.id);
    batch.commit().then(() => clearUnconfirmedCreate(ref.id), async (error: unknown) => {
      if (attempt < MAX_CODE_RETRIES && errorCode(error) === 'permission-denied' && (await codesTaken(ref.id, codes))) {
        repoLog(`survey.create ${ref.id}: codes taken, retrying with new codes`);
        this.sendCreate(ref, fields, freshCodes(), expiresAt, attempt + 1);
        return;
      }
      clearUnconfirmedCreate(ref.id);
      repoError(error, `queued write failed to sync (survey.create ${ref.id}): ${describeError(error)}`);
    });
  }

  async findById(id: string): Promise<Survey | null> {
    const snap = await getDocCacheFirst(doc(getDb(), COLLECTION, id));
    return snap.exists() ? fromSurveyDoc(snap) : null;
  }

  /**
   * The codes, from the admin-only private/codes document; for a 1.0 survey not
   * yet backfilled, from the survey document. Null for anyone who isn't an admin.
   */
  async getCodes(surveyId: string): Promise<SurveyCodes | null> {
    const uid = getFirebaseAuth().currentUser?.uid;
    const survey = await this.findById(surveyId).catch(() => null);
    if (!survey || !uid || !survey.adminUids.includes(uid)) return null;
    const db = getDb();
    const codes = await getDocCacheFirst(doc(db, COLLECTION, surveyId, 'private', 'codes')).catch(() => null);
    const d = codes?.exists() ? codes.data() : (await getDocCacheFirst(doc(db, COLLECTION, surveyId))).data();
    return typeof d?.adminCode === 'string' && typeof d?.surveyorCode === 'string'
      ? { adminCode: d.adminCode, surveyorCode: d.surveyorCode }
      : null;
  }

  async update(id: string, input: UpdateSurveyInput): Promise<Survey> {
    const ref = doc(getDb(), COLLECTION, id);
    const now = nowTimestamp();
    queueWrite(
      updateDoc(ref, { ...stripUndefined(input), updatedAt: now }),
      `survey.update ${id}`, id,
    );
    return fromSurveyDoc(await readOwnWrite(ref, now));
  }

  /**
   * Delete everything under the survey, its joinCodes and the survey itself,
   * reading from and writing to the server. Needs a connection: a queued delete
   * would leave the survey readable on other devices until it synced. Safe to
   * re-run if it fails part-way; automatic deletion removes anything left.
   */
  async delete(id: string): Promise<void> {
    const db = getDb();
    const ref = doc(db, COLLECTION, id);
    const snap = await getDocFromServer(ref).catch((error: unknown) => {
      if (errorCode(error) === 'unavailable') throw new ConnectionRequiredError();
      throw error;
    });
    if (!snap.exists()) return;
    const survey = snap.data() ?? {};
    const refs: FirebaseFirestoreTypes.DocumentReference[] = [];
    for (const sub of SUBCOLLECTIONS) {
      refs.push(...(await getDocsFromServer(collection(db, COLLECTION, id, sub))).docs.map((d: FirebaseFirestoreTypes.DocumentSnapshot) => d.ref));
    }
    // joins can't be listed, but each member's is at joins/{uid}.
    for (const uid of (survey.memberUids ?? []) as string[]) refs.push(doc(db, COLLECTION, id, 'joins', uid));
    const codesRef = doc(db, COLLECTION, id, 'private', 'codes');
    const codes = await getDocFromServer(codesRef);
    const codeSource = codes.exists() ? codes.data() ?? {} : survey;
    for (const code of [codeSource.adminCode, codeSource.surveyorCode]) {
      if (typeof code === 'string') refs.push(doc(db, 'joinCodes', code));
    }
    refs.push(codesRef);
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const r of refs.slice(i, i + BATCH_LIMIT)) batch.delete(r);
      await batch.commit();
    }
    // The survey last: the rules check membership against it for the rest.
    const last = writeBatch(db);
    last.delete(ref);
    await last.commit();
    repoLog(`survey.delete ${id}: ${refs.length + 1} document(s)`);
  }

  subscribeById(id: string, callback: (survey: Survey | null) => void): Unsubscribe {
    return onSnapshot(doc(getDb(), COLLECTION, id), (snap) =>
      callback(snap.exists() ? fromSurveyDoc(snap) : null),
    );
  }

  /**
   * One survey-doc read + three subcollection reads, in parallel — the composed
   * read the port promises. Kept on the repository (decision C) so a backend can
   * own its read strategy; here that's a parallel fan-out over subcollections.
   */
  async getSurveyContext(surveyId: string): Promise<SurveyContext> {
    const db = getDb();
    const [surveySnap, locationsSnap, surveyorsSnap, observationsSnap] = await Promise.all([
      getDocCacheFirst(doc(db, COLLECTION, surveyId)),
      getDocsCacheFirst(collection(db, COLLECTION, surveyId, 'locations'), `surveys/${surveyId}/locations`, { surveyId }),
      getDocsCacheFirst(collection(db, COLLECTION, surveyId, 'surveyors'), `surveys/${surveyId}/surveyors`, { surveyId }),
      getDocsCacheFirst(collection(db, COLLECTION, surveyId, 'observations'), `surveys/${surveyId}/observations`, { surveyId }),
    ]);
    if (!surveySnap.exists()) throw new Error(`Survey ${surveyId} not found`);
    repoLog(
      `survey context ${surveyId}: ${locationsSnap.size} location(s), ` +
        `${surveyorsSnap.size} surveyor(s), ${observationsSnap.size} observation(s)`,
    );
    return {
      survey: fromSurveyDoc(surveySnap),
      locations: locationsSnap.docs.map(fromLocationDoc),
      surveyors: surveyorsSnap.docs.map(fromSurveyorDoc).sort(compareSurveyors),
      observations: observationsSnap.docs.map(fromObservationDoc),
    };
  }

  /**
   * Live counterpart to `getSurveyContext`: four `onSnapshot` listeners (the
   * survey doc + its three subcollections) merged into one `SurveyContext` stream.
   * `includeMetadataChanges` is on so a locally-applied write surfaces immediately
   * from cache (fromCache/pending metadata) rather than waiting on server ack —
   * the read-your-writes offline experience the rest of this repo is built around.
   *
   * We hold the latest snapshot of each part in a local variable and re-emit the
   * merged context on any change, but only once all four listeners have delivered
   * and the survey doc exists — mirroring `getSurveyContext`'s "no survey ⇒ no context" contract.
   */
  subscribeSurveyContext(
    surveyId: string,
    callback: (context: SurveyContext) => void,
    onLost?: () => void,
  ): Unsubscribe {
    const db = getDb();
    const options = { includeMetadataChanges: true };
    let survey: Survey | null = null;
    let locations: SurveyContext['locations'] = [];
    let surveyors: SurveyContext['surveyors'] = [];
    let observations: SurveyContext['observations'] = [];
    // Each listener's first snapshot arrives separately; emitting before all four
    // have landed would report e.g. `surveyors: []` for a survey that has some.
    const loaded = new Set<string>();

    const emit = (part: string) => {
      loaded.add(part);
      if (!survey || loaded.size < 4) return;
      callback({ survey, locations, surveyors, observations });
    };

    // Lost access, reported once: the server says the survey is gone, a listener
    // is refused, this device's uid leaves memberUids (the only sign under the
    // adoption rules), or one of its queued writes is refused.
    const uid = getFirebaseAuth().currentUser?.uid ?? null;
    let lost = false;
    let wasMember = false;
    const lose = (why: string) => {
      if (lost) return;
      lost = true;
      repoLog(`survey ${surveyId} no longer reachable: ${why}`);
      onLost?.();
    };
    // A survey this device created (perhaps offline) can be refused before its
    // create batch reaches the server: the rules can't read a survey that isn't
    // there yet, and the listeners may get there first. So a refusal before the
    // server has ever confirmed the survey means "not yet", not "lost": wait for
    // this device's queued writes, then listen again. Refused after that, it is lost.
    let confirmed = false;
    let stopped = false;
    let retries = 0;
    let listeners: Unsubscribe[] = [];
    const detach = () => {
      for (const unsubscribe of listeners) unsubscribe();
      listeners = [];
    };
    const relisten = (why: string) => {
      detach();
      retries++;
      repoLog(`survey ${surveyId} refused before the server confirmed it (${why}); listening again once queued writes land`);
      waitForPendingWrites(db).then(
        () => { if (!stopped && !lost) attach(); },
        (error: unknown) => repoError(error, `waiting for queued writes failed: ${describeError(error)}`),
      );
    };
    const listenError = (part: string) => (error: unknown) => {
      if (!isLostAccess(error)) {
        repoError(error, `survey listener failed (${part}): ${describeError(error)}`);
      } else if (!confirmed && retries < MAX_UNCONFIRMED_RETRIES) {
        if (listeners.length) relisten(`${part} ${errorCode(error)}`);
      } else {
        lose(`${part} ${errorCode(error)}`);
      }
    };

    const attach = () => { listeners = [
      onSnapshot(doc(db, COLLECTION, surveyId), options, (snap) => {
        const next = snap.exists() ? fromSurveyDoc(snap) : null;
        const member = !!next && !!uid && next.memberUids.includes(uid);
        if (!snap.metadata.fromCache) {
          if (!next) lose('deleted');
          else if (wasMember && !member) lose('removed');
          if (next && !snap.metadata.hasPendingWrites) confirmed = true;
        }
        wasMember = wasMember || member;
        survey = next;
        emit('survey');
      }, listenError('survey')),
      onSnapshot(collection(db, COLLECTION, surveyId, 'locations'), options, (snap) => {
        locations = snap.docs.map(fromLocationDoc);
        emit('locations');
      }, listenError('locations')),
      onSnapshot(collection(db, COLLECTION, surveyId, 'surveyors'), options, (snap) => {
        surveyors = snap.docs.map(fromSurveyorDoc).sort(compareSurveyors);
        emit('surveyors');
      }, listenError('surveyors')),
      onSnapshot(collection(db, COLLECTION, surveyId, 'observations'), options, (snap) => {
        observations = snap.docs.map(fromObservationDoc);
        emit('observations');
      }, listenError('observations')),
    ]; };
    // A survey this device has just created (perhaps offline) and the server
    // hasn't confirmed: listening would be refused (the rules can't read a survey
    // that isn't there yet), and while online the SDK holds a query's first
    // snapshot back for the server, so the context would never load. Nobody else
    // can have added to it, so serve it from this device's cache, re-read on each
    // local write, and listen to the server once the create is confirmed.
    let stopLocal: (() => void) | null = null;
    const serveFromCache = () => {
      let reading = false;
      let again = false;
      const timers = new Set<ReturnType<typeof setTimeout>>();
      const read = async () => {
        if (reading) { again = true; return; }
        reading = true;
        try {
          const [s, l, sv, o] = await Promise.all([
            getDocFromCache(doc(db, COLLECTION, surveyId)).catch(() => null),
            getDocsFromCache(collection(db, COLLECTION, surveyId, 'locations')).catch(() => null),
            getDocsFromCache(collection(db, COLLECTION, surveyId, 'surveyors')).catch(() => null),
            getDocsFromCache(collection(db, COLLECTION, surveyId, 'observations')).catch(() => null),
          ]);
          if (stopped || !stopLocal) return;
          if (s?.exists()) survey = fromSurveyDoc(s);
          if (l) locations = l.docs.map(fromLocationDoc);
          if (sv) surveyors = sv.docs.map(fromSurveyorDoc).sort(compareSurveyors);
          if (o) observations = o.docs.map(fromObservationDoc);
          for (const part of ['locations', 'surveyors', 'observations']) loaded.add(part);
          emit('survey');
        } finally {
          reading = false;
          if (again) { again = false; void read(); }
        }
      };
      // The native SDK can run a cache read before a write queued just ahead of
      // it (see readOwnWrite), so read again shortly after each write too.
      const readSoon = () => {
        void read();
        for (const ms of LOCAL_REREAD_MS) {
          const timer = setTimeout(() => { timers.delete(timer); void read(); }, ms);
          timers.add(timer);
        }
      };
      const stopWrites = onLocalWrite(surveyId, readSoon);
      const stopSettled = onCreateSettled(surveyId, () => {
        stop();
        repoLog(`survey ${surveyId} confirmed by the server; listening to it`);
        if (!stopped && !lost) attach();
      });
      const stop = () => {
        stopWrites();
        stopSettled();
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
        stopLocal = null;
      };
      stopLocal = stop;
      readSoon();
    };

    if (isUnconfirmedCreate(surveyId)) serveFromCache();
    else attach();
    const stopRejected = onRejectedWrite(surveyId, () => lose('write refused'));

    return () => {
      stopped = true;
      stopLocal?.();
      detach();
      stopRejected();
    };
  }
}

/** Times a survey not yet confirmed by the server is listened to again before it counts as lost. */
const MAX_UNCONFIRMED_RETRIES = 3;

/** Extra cache re-reads (ms after a local write) while serving an unconfirmed survey from the cache. */
const LOCAL_REREAD_MS = [100, 500];

function freshCodes(): SurveyCodes {
  const adminCode = generateSurveyCode();
  let surveyorCode = generateSurveyCode();
  while (surveyorCode === adminCode) surveyorCode = generateSurveyCode();
  return { adminCode, surveyorCode };
}

/** Whether either code already points at a different survey (a clash, not some other rejection). */
async function codesTaken(surveyId: string, codes: SurveyCodes): Promise<boolean> {
  for (const code of [codes.adminCode, codes.surveyorCode]) {
    const snap = await getDocFromServer(doc(getDb(), 'joinCodes', code)).catch(() => null);
    if (snap?.exists() && snap.data()?.surveyId !== surveyId) return true;
  }
  return false;
}
