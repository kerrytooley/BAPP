import {
  applySurveyorDefaults,
  compareSurveyors,
  type Surveyor,
  type CreateSurveyorInput,
  type UpdateSurveyorInput,
  type SurveyorRepository,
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
  toDateRequired,
  stripUndefined,
  nowTimestamp,
  queueWrite,
  getDocCacheFirst,
  getDocsCacheFirst,
  readOwnWrite,
} from '../config/firestore-mapping';
import { childExpiryField } from '../config/survey-expiry';

/** Surveyors live under `surveys/{surveyId}/surveyors/{id}`. */
const SUBCOLLECTION = 'surveyors';

/** Map a Firestore document to a domain Surveyor. Exported for `getSurveyContext`. */
export function fromSurveyorDoc(snap: FirebaseFirestoreTypes.DocumentSnapshot): Surveyor {
  const d = (snap.data() ?? {}) as FirebaseFirestoreTypes.DocumentData;
  return {
    id: snap.id,
    surveyId: d.surveyId,
    locationId: d.locationId ?? null,
    name: d.name ?? null,
    isLead: d.isLead ?? false,
    status: d.status ?? 'pending',
    data: d.data ?? {},
    createdAt: toDateRequired(d.createdAt),
    updatedAt: toDateRequired(d.updatedAt),
  };
}

export class FirebaseSurveyorRepository implements SurveyorRepository {
  async create(input: CreateSurveyorInput): Promise<Surveyor> {
    const col = collection(getDb(), 'surveys', input.surveyId, SUBCOLLECTION);
    const ref = doc(col);
    const now = nowTimestamp();
    const expiry = await childExpiryField(input.surveyId);
    // Queue the write (awaiting server ack hangs offline) and read back from cache.
    queueWrite(
      setDoc(ref, {
        ...stripUndefined(applySurveyorDefaults(input)),
        ...expiry,
        id: ref.id,
        createdAt: now,
        updatedAt: now,
      }),
      `surveyor.create ${ref.id}`, input.surveyId,
    );
    return fromSurveyorDoc(await readOwnWrite(ref, now));
  }

  async findById(surveyId: string, id: string): Promise<Surveyor | null> {
    const snap = await getDocCacheFirst(doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id));
    return snap.exists() ? fromSurveyorDoc(snap) : null;
  }

  async findBySurveyId(surveyId: string): Promise<Surveyor[]> {
    const snap = await getDocsCacheFirst(
      collection(getDb(), 'surveys', surveyId, SUBCOLLECTION), `surveys/${surveyId}/${SUBCOLLECTION}`, { surveyId },
    );
    return snap.docs.map(fromSurveyorDoc).sort(compareSurveyors);
  }

  async update(surveyId: string, id: string, input: UpdateSurveyorInput): Promise<Surveyor> {
    if (!(await this.findById(surveyId, id))) throw new Error(`Surveyor ${id} not found`);
    const ref = doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id);
    const now = nowTimestamp();
    // Re-stamp the survey's deletion date: it may have been brought forward.
    const expiry = await childExpiryField(surveyId);
    queueWrite(
      updateDoc(ref, { ...stripUndefined(input), ...expiry, updatedAt: now }),
      `surveyor.update ${id}`, surveyId,
    );
    return fromSurveyorDoc(await readOwnWrite(ref, now));
  }

  async delete(surveyId: string, id: string): Promise<void> {
    // Queued, not awaited (offline-safe); deleting a missing doc is a no-op.
    queueWrite(deleteDoc(doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id)), `surveyor.delete ${id}`, surveyId);
  }

  subscribeBySurveyId(surveyId: string, callback: (surveyors: Surveyor[]) => void): Unsubscribe {
    const col = collection(getDb(), 'surveys', surveyId, SUBCOLLECTION);
    return onSnapshot(col, (snap) => callback(snap.docs.map(fromSurveyorDoc).sort(compareSurveyors)));
  }
}
