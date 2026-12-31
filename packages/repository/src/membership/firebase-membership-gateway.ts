import {
  ConnectionRequiredError,
  removedUids,
  type CodeTarget,
  type MemberRemoval,
  type MembershipGateway,
  type SurveyCodes,
  type SurveyRole,
} from '@bapp/domain';
import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  query,
  where,
  writeBatch,
} from '@react-native-firebase/firestore';
import { onAuthStateChanged } from '@react-native-firebase/auth';
import { getDb, getFirebaseAuth } from '../config/firebase-app';
import { nowTimestamp, queueWrite, toDateOrNull } from '../config/firestore-mapping';
import { describeError, errorCode, repoError, repoLog } from '../config/logger';

export interface FirebaseMembershipGatewayOptions {
  /**
   * Fall back to finding a code on the survey documents, for 1.0 surveys that
   * have no joinCodes entry yet. On until the backfill and switch-over
   * (`config/flags` `legacyCodes`).
   */
  legacyLookup?: () => boolean;
  /** How long a join waits for the server to accept it before carrying on. */
  joinAckTimeoutMs?: number;
  /**
   * How long a code lookup waits for the server. With no signal, Firestore can
   * take half a minute to decide it's offline; this answers "couldn't check"
   * sooner (an `unavailable` error), so the user knows to try again later.
   */
  lookupTimeoutMs?: number;
}

/** Reject with `unavailable` if `promise` hasn't settled by `deadline` (epoch ms). */
function beforeDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error('The server did not answer in time'), { code: 'unavailable' })),
      Math.max(deadline - Date.now(), 0),
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Pauses between tries of a server read that came back `unavailable`. */
const RETRY_DELAYS_MS = [250, 500, 1_000, 2_000];

/**
 * A server read, tried again while it comes back `unavailable` and there's
 * time before `deadline`: just after launch Firestore can answer `unavailable`
 * before its connection is up. Offline, the last `unavailable` is thrown.
 */
async function readBeforeDeadline<T>(read: () => Promise<T>, deadline: number): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await beforeDeadline(read(), deadline);
    } catch (error) {
      const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
      if (errorCode(error) !== 'unavailable' || Date.now() + delay >= deadline) throw error;
      repoLog(`code lookup: server unavailable, trying again in ${delay}ms`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/**
 * Membership against Firestore (FIREBASE_ARCHITECTURE.md, "Survey membership"):
 * `joinCodes/{code}` resolves a code; a join is one batch of the device's
 * `joins/{uid}` proof and its uid added to the survey's member lists.
 * Codes are credentials: they never appear in logs.
 */
export class FirebaseMembershipGateway implements MembershipGateway {
  private readonly legacyLookup: () => boolean;
  private readonly joinAckTimeoutMs: number;
  private readonly lookupTimeoutMs: number;

  constructor({ legacyLookup = () => true, joinAckTimeoutMs = 10_000, lookupTimeoutMs = 8_000 }: FirebaseMembershipGatewayOptions = {}) {
    this.legacyLookup = legacyLookup;
    this.joinAckTimeoutMs = joinAckTimeoutMs;
    this.lookupTimeoutMs = lookupTimeoutMs;
  }

  currentUid(): string | null {
    return getFirebaseAuth().currentUser?.uid ?? null;
  }

  waitForUid(timeoutMs: number): Promise<string | null> {
    const now = this.currentUid();
    if (now) return Promise.resolve(now);
    return new Promise((resolve) => {
      let result: string | null | undefined;
      const unsubscribers: (() => void)[] = [];
      const finish = (uid: string | null) => {
        if (result !== undefined) return;
        result = uid;
        for (const stop of unsubscribers) stop();
        resolve(uid);
      };
      const timer = setTimeout(() => finish(null), timeoutMs);
      unsubscribers.push(() => clearTimeout(timer));
      const stopListening = onAuthStateChanged(getFirebaseAuth(), (user) => {
        if (user?.uid) finish(user.uid);
      });
      // The listener can fire synchronously, before it could be stored.
      if (result === undefined) unsubscribers.push(stopListening);
      else stopListening();
    });
  }

  /** Server-only: a cached "no such code" could be stale, and codes must be checked against what's live. */
  async lookup(code: string): Promise<CodeTarget | null> {
    const deadline = Date.now() + this.lookupTimeoutMs;
    const snap = await readBeforeDeadline(() => getDocFromServer(doc(getDb(), 'joinCodes', code)), deadline).catch((error: unknown) => {
      repoLog(`code lookup failed: ${describeError(error)}`);
      throw error;
    });
    if (snap.exists()) {
      const d = snap.data() ?? {};
      if (typeof d.surveyId === 'string' && (d.role === 'admin' || d.role === 'surveyor')) {
        repoLog(`code lookup: found ${d.surveyId}`);
        return { surveyId: d.surveyId, role: d.role };
      }
    }
    if (!this.legacyLookup()) {
      repoLog('code lookup: not found');
      return null;
    }
    for (const [field, role] of [['adminCode', 'admin'], ['surveyorCode', 'surveyor']] as const) {
      const found = await this.legacyQuery(field, code, deadline);
      if (found) {
        repoLog(`code lookup: found ${found} (legacy)`);
        return { surveyId: found, role };
      }
    }
    repoLog('code lookup: not found');
    return null;
  }

  /** 1.0 surveys keep their codes on the survey document. Denied once the membership rules are live: treated as no match. */
  private async legacyQuery(field: 'adminCode' | 'surveyorCode', code: string, deadline: number): Promise<string | null> {
    try {
      const snap = await readBeforeDeadline(
        () => getDocsFromServer(query(collection(getDb(), 'surveys'), where(field, '==', code), limit(1))),
        deadline,
      );
      return snap.empty ? null : snap.docs[0].id;
    } catch (error) {
      if (errorCode(error) === 'permission-denied') return null;
      throw error;
    }
  }

  /**
   * Waits (briefly) for the server to accept the join, so the reads that follow
   * pass the rules. A rejection (e.g. the codes changed) is thrown.
   */
  async join(surveyId: string, code: string, role: SurveyRole): Promise<void> {
    const uid = this.currentUid();
    if (!uid) throw new Error('join needs a signed-in device');
    const db = getDb();
    const expiresAt = await this.codeExpiry(code);
    const batch = writeBatch(db);
    batch.set(doc(db, 'surveys', surveyId, 'joins', uid), { code, ...(expiresAt ? { expiresAt } : {}) });
    batch.update(doc(db, 'surveys', surveyId), {
      memberUids: arrayUnion(uid),
      ...(role === 'admin' ? { adminUids: arrayUnion(uid) } : {}),
      updatedAt: nowTimestamp(),
    });
    const commit = batch.commit();
    repoLog(`write queued: survey.join ${surveyId} as ${role}`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), this.joinAckTimeoutMs); });
    try {
      const outcome = await Promise.race([commit, timeout]);
      if (outcome === 'timeout') {
        repoLog(`survey.join ${surveyId}: not yet acknowledged; carrying on`);
        queueWrite(commit, `survey.join ${surveyId}`);
      }
    } catch (error) {
      repoError(error, `survey.join ${surveyId} rejected: ${describeError(error)}`);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The joins proof expires with the code (which expires with its survey). */
  private async codeExpiry(code: string): Promise<Date | null> {
    const snap = await getDocFromServer(doc(getDb(), 'joinCodes', code)).catch(() => null);
    return snap?.exists() ? toDateOrNull(snap.data()?.expiresAt) : null;
  }

  /** Server-only, like lookup. Refused (null) once the membership rules are live. */
  async legacyCode(surveyId: string, role: SurveyRole): Promise<string | null> {
    try {
      const snap = await getDocFromServer(doc(getDb(), 'surveys', surveyId));
      const code = snap.exists() ? snap.data()?.[role === 'admin' ? 'adminCode' : 'surveyorCode'] : null;
      return typeof code === 'string' ? code : null;
    } catch (error) {
      if (errorCode(error) === 'permission-denied') return null;
      throw error;
    }
  }

  /**
   * One batch: new codes (private/codes and joinCodes), the old joinCodes
   * deleted, and the removed devices taken off the member lists. Their joins
   * proofs go in a second batch (the rules need the first one's result).
   * Needs a connection: old codes must stop working now, not whenever this syncs.
   */
  async replaceCodes(surveyId: string, previous: SurveyCodes, next: SurveyCodes, remove: MemberRemoval): Promise<void> {
    const db = getDb();
    const survey = await getDocFromServer(doc(db, 'surveys', surveyId)).catch((error: unknown) => {
      if (errorCode(error) === 'unavailable') throw new ConnectionRequiredError();
      throw error;
    });
    const cached = survey.exists() ? survey.data() ?? {} : {};
    const removeUids = removedUids(Array.isArray(cached.memberUids) ? cached.memberUids : [], remove);
    const expiresAt = toDateOrNull(cached.expiresAt);
    const expiry = expiresAt ? { expiresAt } : {};
    const batch = writeBatch(db);
    batch.set(doc(db, 'surveys', surveyId, 'private', 'codes'), { ...next, ...expiry });
    batch.set(doc(db, 'joinCodes', next.adminCode), { surveyId, role: 'admin', ...expiry });
    batch.set(doc(db, 'joinCodes', next.surveyorCode), { surveyId, role: 'surveyor', ...expiry });
    batch.delete(doc(db, 'joinCodes', previous.adminCode));
    batch.delete(doc(db, 'joinCodes', previous.surveyorCode));
    const surveyUpdate: Record<string, unknown> = { updatedAt: nowTimestamp() };
    if (typeof cached.adminCode === 'string' || typeof cached.surveyorCode === 'string') Object.assign(surveyUpdate, next);
    if (removeUids.length) {
      surveyUpdate.memberUids = arrayRemove(...removeUids);
      surveyUpdate.adminUids = arrayRemove(...removeUids);
    }
    batch.update(doc(db, 'surveys', surveyId), surveyUpdate);
    await batch.commit();
    if (removeUids.length) {
      const proofs = writeBatch(db);
      for (const uid of removeUids) proofs.delete(doc(db, 'surveys', surveyId, 'joins', uid));
      queueWrite(proofs.commit(), `survey.removeMembers ${surveyId}`);
    }
    repoLog(`survey.replaceCodes ${surveyId}: ${removeUids.length} device(s) removed`);
  }
}
