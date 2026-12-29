import { doc } from '@react-native-firebase/firestore';
import { getDb } from './firebase-app';
import { getDocCacheFirst, toDateOrNull } from './firestore-mapping';

/**
 * The survey's deletion date, which every child document carries too (the
 * rules require a child's expiresAt to be no later than its survey's, so one
 * TTL policy per collection deletes everything on time). Read cache-first, so
 * it works offline. Null for a 1.0 survey that hasn't been backfilled yet.
 */
export async function surveyExpiry(surveyId: string): Promise<Date | null> {
  const snap = await getDocCacheFirst(doc(getDb(), 'surveys', surveyId)).catch(() => null);
  return snap?.exists() ? toDateOrNull(snap.data()?.expiresAt) : null;
}

/** The expiresAt field to write on a child: omitted when the survey has none. */
export async function childExpiryField(surveyId: string): Promise<{ expiresAt?: Date }> {
  const expiresAt = await surveyExpiry(surveyId);
  return expiresAt ? { expiresAt } : {};
}
