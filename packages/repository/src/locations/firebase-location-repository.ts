import {
  applyLocationDefaults,
  type Location,
  type CreateLocationInput,
  type UpdateLocationInput,
  type LocationRepository,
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

/** Locations live under `surveys/{surveyId}/locations/{id}` (see FIREBASE_ARCHITECTURE.md). */
const SUBCOLLECTION = 'locations';

/** Map a Firestore document to a domain Location. Exported so the survey repo
 *  can build `getSurveyContext` without re-implementing the mapping. */
export function fromLocationDoc(snap: FirebaseFirestoreTypes.DocumentSnapshot): Location {
  const d = (snap.data() ?? {}) as FirebaseFirestoreTypes.DocumentData;
  return {
    id: snap.id,
    surveyId: d.surveyId,
    name: d.name ?? null,
    boundaryPosition: d.boundaryPosition ?? null,
    frontViewImage: d.frontViewImage ?? null,
    equipmentImage: d.equipmentImage ?? null,
    equipmentInformation: d.equipmentInformation ?? null,
    notes: Array.isArray(d.notes)
      ? d.notes.map((n: { text?: string; time?: unknown }) => ({ text: n.text ?? '', time: toDateRequired(n.time) }))
      : null,
    data: d.data ?? {},
    createdAt: toDateRequired(d.createdAt),
    updatedAt: toDateRequired(d.updatedAt),
  };
}

export class FirebaseLocationRepository implements LocationRepository {
  async create(input: CreateLocationInput): Promise<Location> {
    const col = collection(getDb(), 'surveys', input.surveyId, SUBCOLLECTION);
    // Pre-generate the id so we know it before the write resolves.
    const ref = doc(col);
    const now = nowTimestamp();
    const expiry = await childExpiryField(input.surveyId);
    // Queue the write (do not await server ack — that hangs offline) and read the
    // result back from the local cache. See firestore-mapping.ts `queueWrite`.
    queueWrite(
      setDoc(ref, {
        // Business defaults come from the shared domain normalizer — never
        // re-implemented here. This backend owns only id + timestamps.
        ...stripUndefined(applyLocationDefaults(input)),
        ...expiry,
        id: ref.id,
        createdAt: now,
        updatedAt: now,
      }),
      `location.create ${ref.id}`, input.surveyId,
    );
    return fromLocationDoc(await readOwnWrite(ref, now));
  }

  async findById(surveyId: string, id: string): Promise<Location | null> {
    const snap = await getDocCacheFirst(doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id));
    return snap.exists() ? fromLocationDoc(snap) : null;
  }

  async findBySurveyId(surveyId: string): Promise<Location[]> {
    const snap = await getDocsCacheFirst(
      collection(getDb(), 'surveys', surveyId, SUBCOLLECTION), `surveys/${surveyId}/${SUBCOLLECTION}`, { surveyId },
    );
    return snap.docs.map(fromLocationDoc);
  }

  async update(surveyId: string, id: string, input: UpdateLocationInput): Promise<Location> {
    if (!(await this.findById(surveyId, id))) throw new Error(`Location ${id} not found`);
    const ref = doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id);
    const now = nowTimestamp();
    // Re-stamp the survey's deletion date: it may have been brought forward.
    const expiry = await childExpiryField(surveyId);
    queueWrite(
      updateDoc(ref, { ...stripUndefined(input), ...expiry, updatedAt: now }),
      `location.update ${id}`, surveyId,
    );
    return fromLocationDoc(await readOwnWrite(ref, now));
  }

  async delete(surveyId: string, id: string): Promise<void> {
    // Queued, not awaited (offline-safe); deleting a missing doc is a no-op.
    queueWrite(deleteDoc(doc(getDb(), 'surveys', surveyId, SUBCOLLECTION, id)), `location.delete ${id}`, surveyId);
  }

  subscribeBySurveyId(surveyId: string, callback: (locations: Location[]) => void): Unsubscribe {
    const col = collection(getDb(), 'surveys', surveyId, SUBCOLLECTION);
    return onSnapshot(col, (snap) => callback(snap.docs.map(fromLocationDoc)));
  }
}
