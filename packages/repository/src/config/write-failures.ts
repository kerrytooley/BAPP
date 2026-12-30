// Queued writes are fired without awaiting (see `queueWrite`), so the server's
// refusal arrives later, out of band. A refusal that means "this device can no
// longer reach the survey" is reported here, per survey, so whatever is showing
// that survey can tell the user.
import { errorCode } from './logger';

type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();

/** Error codes meaning the survey is gone or this device was removed from it. */
const LOST_ACCESS = new Set(['permission-denied', 'not-found']);

/** Whether a Firestore error means this device has lost the survey. */
export function isLostAccess(error: unknown): boolean {
  const code = errorCode(error);
  return code !== null && LOST_ACCESS.has(code);
}

/** Report a queued write for `surveyId` that the server refused. */
export function reportRejectedWrite(surveyId: string, error: unknown): void {
  if (!isLostAccess(error)) return;
  for (const listener of [...(listeners.get(surveyId) ?? [])]) listener();
}

/** Called when a queued write for `surveyId` is refused for lost access. */
export function onRejectedWrite(surveyId: string, listener: Listener): () => void {
  if (!listeners.has(surveyId)) listeners.set(surveyId, new Set());
  listeners.get(surveyId)!.add(listener);
  return () => {
    const set = listeners.get(surveyId);
    set?.delete(listener);
    if (set?.size === 0) listeners.delete(surveyId);
  };
}
