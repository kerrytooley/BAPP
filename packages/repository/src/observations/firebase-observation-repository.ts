import {
  applyObservationDefaults,
  type Observation,
  type CreateObservationInput,
  type UpdateObservationInput,
  type ObservationRepository,
  type Unsubscribe,
} from '@bapp/domain';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  type FirebaseFirestoreTypes,
} from '@react-native-firebase/firestore';
import { getDb } from '../config/firebase-app';
import {
  toDateOrNull,
  toDateRequired,
  stripUndefined,
  nowTimestamp,
  queueWrite,
  getDocCacheFirst,
  getDocsCacheFirst,
  readOwnWrite,
} from '../config/firestore-mapping';
import { childExpiryField } from '../config/survey-expiry';

/** Observations live under `surveys/{surveyId}/observations/{id}`. */
const SUBCOLLECTION = 'observations';

/** Map a Firestore document to a domain Observation. Exported for `getSurveyContext`. */
export function fromObservationDoc(snap: FirebaseFirestoreTypes.DocumentSnapshot): Observation {
  const d = (snap.data() ?? {}) as FirebaseFirestoreTypes.DocumentData;
  return {
    id: snap.id,
    surveyId: d.surveyId,
    locationId: d.locationId,
    surveyorId: d.surveyorId,
    species: d.species ?? null,
    firstSeenAt: toDateOrNull(d.firstSeenAt),
    lastSeenAt: toDateOrNull(d.lastSeenAt),
    seenCount: d.seenCount ?? 0,
    heardCount: d.heardCount ?? 0,
    frequency: d.frequency ?? null,
    direction: d.direction ?? null,
    notes: d.notes ?? null,
    emergence: d.emergence ?? false,
    flightPaths: d.flightPaths ?? [],
    data: d.data ?? {},
    createdAt: toDateRequired(d.createdAt),
    updatedAt: toDateRequired(d.updatedAt),
  };
}

export class FirebaseObservationRepository implements ObservationRepository {
  async create(input: CreateObservationInput): Promise<Observation> {
    const col = collection(getDb(), 'surveys', input.surveyId, SUBCOLLECTION);
    const ref = doc(col);
    const now = nowTimestamp();
    const expiry = await childExpiryField(input.surveyId);
    // Queue the write (awaiting server ack hangs offline) and read back from cache.
    queueWrite(
      setDoc(ref, {
        ...stripUndefined(applyObservationDefaults(input)),
        ...expiry,
        id: ref.id,
        createdAt: now,
        updatedAt: now,
      }),
      `observation.create ${ref.id}`, input.surveyId,
    );
    return fromObservationDoc(await readOwnWrite(ref, now));
  }

  async findById(surveyId: string, id: string): Promise<Observation | null> {
    const snap = await getDocCacheFirst(doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id));
    return snap.exists() ? fromObservationDoc(snap) : null;
  }

  async findBySurveyId(surveyId: string): Promise<Observation[]> {
    const snap = await getDocsCacheFirst(
      collection(getDb(), 'surveys', surveyId, SUBCOLLECTION), `surveys/${surveyId}/${SUBCOLLECTION}`, { surveyId },
    );
    return snap.docs.map(fromObservationDoc);
  }

  async findByLocationId(surveyId: string, locationId: string): Promise<Observation[]> {
    return (await this.findBySurveyId(surveyId)).filter((o) => o.locationId === locationId);
  }

  async update(surveyId: string, id: string, input: UpdateObservationInput): Promise<Observation> {
    if (!(await this.findById(surveyId, id))) throw new Error(`Observation ${id} not found`);
    const ref = doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id);
    const now = nowTimestamp();
    // Re-stamp the survey's deletion date: it may have been brought forward.
    const expiry = await childExpiryField(surveyId);
    queueWrite(
      updateDoc(ref, { ...stripUndefined(input), ...expiry, updatedAt: now }),
      `observation.update ${id}`, surveyId,
    );
    return fromObservationDoc(await readOwnWrite(ref, now));
  }

  async delete(surveyId: string, id: string): Promise<void> {
    // Queued, not awaited (offline-safe); deleting a missing doc is a no-op.
    queueWrite(deleteDoc(doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id)), `observation.delete ${id}`, surveyId);
  }

  subscribeByLocationId(surveyId: string, locationId: string, callback: (observations: Observation[]) => void): Unsubscribe {
    return this.subscribeBySurveyId(surveyId, (observations) =>
      callback(observations.filter((o) => o.locationId === locationId)),
    );
  }

  subscribeBySurveyId(surveyId: string, callback: (observations: Observation[]) => void): Unsubscribe {
    const col = collection(getDb(), 'surveys', surveyId, SUBCOLLECTION);
    return onSnapshot(col, (snap) => callback(snap.docs.map(fromObservationDoc)));
  }
}
