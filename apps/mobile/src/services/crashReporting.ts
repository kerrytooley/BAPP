import {
    getCrashlytics,
    log,
    recordError,
    setUserId,
} from '@react-native-firebase/crashlytics';

/**
 * Remote diagnostics via Firebase Crashlytics. Breadcrumbs (`logEvent`) are only
 * uploaded attached to a report, so anything worth seeing off-device must also
 * go through `reportError`. Everything is mirrored to the console for dev.
 *
 * Crashlytics is disabled in debug builds by default, so dev runs don't upload.
 */

function safely(fn: () => unknown): void {
    try {
        void Promise.resolve(fn()).catch(() => undefined);
    } catch {
        // Diagnostics must never break the app (e.g. native module unavailable).
    }
}

export function logEvent(message: string): void {
    console.log(message);
    safely(() => log(getCrashlytics(), message));
}

export function reportError(error: unknown, context: string): void {
    console.error(`${context}:`, error);
    const err = error instanceof Error ? error : new Error(String(error));
    safely(() => {
        const crashlytics = getCrashlytics();
        log(crashlytics, context);
        return recordError(crashlytics, err);
    });
}

/** Tag reports with the Firebase user id so one tester's sessions can be followed. */
export function identifyUser(userId: string | null): void {
    safely(() => setUserId(getCrashlytics(), userId ?? ''));
}
