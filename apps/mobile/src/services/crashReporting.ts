import { NativeModules } from 'react-native';
import type * as CrashlyticsModule from '@react-native-firebase/crashlytics';

/**
 * Remote diagnostics via Firebase Crashlytics. Breadcrumbs (`logEvent`) are only
 * uploaded attached to a report, so anything worth seeing off-device must also
 * go through `reportError`. Everything is mirrored to the console for dev.
 *
 * Crashlytics is disabled in debug builds by default, so dev runs don't upload.
 */

type Crashlytics = typeof CrashlyticsModule;

let crashlyticsModule: Crashlytics | null | undefined;

/** Loaded lazily: the package throws on import when the native module isn't in
 *  the binary (e.g. an older dev client). Check first, because a failed lazy
 *  `require` is reported by Metro as a fatal error rather than thrown. */
function loadCrashlytics(): Crashlytics | null {
    if (crashlyticsModule === undefined) {
        crashlyticsModule = null;
        if (NativeModules.RNFBCrashlyticsModule) {
            try {
                // eslint-disable-next-line @typescript-eslint/no-var-requires
                crashlyticsModule = require('@react-native-firebase/crashlytics') as Crashlytics;
            } catch {
                crashlyticsModule = null;
            }
        }
    }
    return crashlyticsModule;
}

function safely(fn: (c: Crashlytics) => unknown): void {
    const c = loadCrashlytics();
    if (!c) return;
    try {
        void Promise.resolve(fn(c)).catch(() => undefined);
    } catch {
        // Diagnostics must never break the app.
    }
}

export function logEvent(message: string): void {
    console.log(message);
    safely((c) => c.log(c.getCrashlytics(), message));
}

export function reportError(error: unknown, context: string): void {
    console.error(`${context}:`, error);
    const err = error instanceof Error ? error : new Error(String(error));
    safely((c) => {
        const crashlytics = c.getCrashlytics();
        c.log(crashlytics, context);
        return c.recordError(crashlytics, err);
    });
}

/** Tag reports with the Firebase user id so one tester's sessions can be followed. */
export function identifyUser(userId: string | null): void {
    safely((c) => c.setUserId(c.getCrashlytics(), userId ?? ''));
}
