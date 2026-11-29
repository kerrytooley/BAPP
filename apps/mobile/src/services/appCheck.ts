import { NativeModules } from 'react-native';
import type * as AppCheckModule from '@react-native-firebase/app-check';
import { logEvent, reportError } from '@services/crashReporting';

/**
 * Firebase App Check: attests that backend requests come from the genuine app
 * (Play Integrity on Android, App Attest with DeviceCheck fallback on iOS).
 * Dev builds use the debug provider, since simulators/emulators can't attest;
 * register the debug token printed in the native logs (or set a fixed one via
 * `EXPO_PUBLIC_APP_CHECK_DEBUG_TOKEN`) under Firebase Console > App Check >
 * Manage debug tokens.
 */

type AppCheck = typeof AppCheckModule;

/** Same guard as crashReporting: the package throws on import when the native
 *  module isn't in the binary (e.g. a dev client built before App Check). */
function loadAppCheck(): AppCheck | null {
    if (!NativeModules.RNFBAppCheckModule) return null;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        return require('@react-native-firebase/app-check') as AppCheck;
    } catch {
        return null;
    }
}

let initialized = false;

/** Must run before any Auth/Firestore/Storage call. Never throws: a failure is
 *  reported and the app continues (requests are then rejected only if App
 *  Check enforcement is turned on for that service). */
export async function initAppCheck(): Promise<void> {
    if (initialized) return;

    const appCheck = loadAppCheck();
    if (!appCheck) {
        logEvent('[appCheck] native module missing; rebuild the dev client to enable App Check');
        return;
    }

    try {
        const { getApp } = await import('@react-native-firebase/app');
        const debugToken = __DEV__ ? process.env.EXPO_PUBLIC_APP_CHECK_DEBUG_TOKEN || undefined : undefined;

        const provider = new appCheck.ReactNativeFirebaseAppCheckProvider();
        provider.configure({
            android: {
                provider: __DEV__ ? 'debug' : 'playIntegrity',
                debugToken,
            },
            apple: {
                provider: __DEV__ ? 'debug' : 'appAttestWithDeviceCheckFallback',
                debugToken,
            },
        });

        const instance = await appCheck.initializeAppCheck(getApp(), {
            provider,
            isTokenAutoRefreshEnabled: true,
        });
        initialized = true;
        logEvent(`[appCheck] initialized (${__DEV__ ? 'debug' : 'attestation'} provider)`);

        // Dev-only self-check: a rejected/unregistered debug token surfaces here
        // immediately instead of only in the console metrics.
        if (__DEV__) {
            appCheck.getToken(instance)
                .then(() => logEvent('[appCheck] token check OK — Firebase accepted the debug token'))
                .catch((error) => reportError(error, '[appCheck] token check FAILED (is the debug token registered?)'));
        }
    } catch (error) {
        reportError(error, '[appCheck] initialization failed');
    }
}
