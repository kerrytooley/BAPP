import { doc, getDocFromCache, getDocFromServer } from '@react-native-firebase/firestore';
import { getDb } from './firebase-app';
import { describeError, errorCode, repoLog } from './logger';

/** Waits before reading the flags again after a refusal (see refresh). */
const REFUSED_RETRY_MS = [500, 1000, 2000];

/**
 * App settings from `config/flags`, written only with the Admin SDK (the rules
 * let signed-in devices read it). Read from the cache at once, then refreshed
 * from the server; until a value arrives, the defaults apply.
 *
 * - `legacyCodes` (default true): keep 1.0's way of finding surveys working
 *   (codes on the survey document). Turned off at the switch-over.
 * - `minVersionIos` / `minVersionAndroid` (default none): older app versions
 *   are asked to update. `storeUrlIos` / `storeUrlAndroid`: where to.
 */
export class FirebaseAppFlags {
  private legacy = true;
  private values: Record<string, unknown> = {};
  private readonly listeners = new Set<() => void>();

  legacyCodes = (): boolean => this.legacy;

  /** A string setting, or null when unset. */
  text(key: 'minVersionIos' | 'minVersionAndroid' | 'storeUrlIos' | 'storeUrlAndroid'): string | null {
    const value = this.values[key];
    return typeof value === 'string' && value ? value : null;
  }

  /** Called after each change of settings. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async refresh(): Promise<void> {
    const ref = doc(getDb(), 'config', 'flags');
    const cached = await getDocFromCache(ref).catch(() => null);
    if (cached?.exists()) this.apply(cached.data());
    for (let attempt = 0; ; attempt++) {
      try {
        const snap = await getDocFromServer(ref);
        if (snap.exists()) this.apply(snap.data());
        return;
      } catch (error) {
        // Auth reports a new user a moment before Firestore sends requests as
        // that user, so straight after a first sign-in the read can be refused
        // as signed out: try again shortly.
        const delay = REFUSED_RETRY_MS[attempt];
        if (errorCode(error) === 'permission-denied' && delay !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
        // Offline, or the live rules don't expose config yet: keep what we have.
        repoLog(`flags refresh skipped: ${describeError(error)}`);
        return;
      }
    }
  }

  private apply(data: Record<string, unknown> | undefined): void {
    if (!data) return;
    if (typeof data.legacyCodes === 'boolean') this.legacy = data.legacyCodes;
    this.values = { ...data };
    for (const listener of this.listeners) listener();
  }
}
