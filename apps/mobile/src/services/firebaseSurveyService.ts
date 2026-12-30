import { FieldValidator, SurveyService } from '@bapp/domain';
import { identifyUser, logEvent, reportError } from '@services/crashReporting';
import { initAppCheck } from '@services/appCheck';
import { SecureCodeDirectory } from '@services/codeDirectory';
import { adoptRecentSurveys } from '@services/membershipMigration';
import { setAppSettings } from '@services/appSettings';

/**
 * Firebase (react-native-firebase) backend wiring. Kept in its own module so the
 * default in-memory path never pulls the native SDK into the bundle graph. The
 * repositories load only when {@link createFirebaseSurveyService} is called.
 */

/** Opt-in via `EXPO_PUBLIC_USE_FIREBASE=true` (build/dev env). */
export function isFirebaseEnabled(): boolean {
    return process.env.EXPO_PUBLIC_USE_FIREBASE === 'true';
}

type EmulatorConfig = { host: string; firestorePort: number; authPort: number; storagePort: number };

function portOrDefault(value: string | undefined, fallback: number): number {
    const port = Number(value);
    return value && Number.isInteger(port) && port > 0 ? port : fallback;
}

/**
 * Emulator Suite settings when `EXPO_PUBLIC_FIREBASE_EMULATOR=true`, else
 * undefined. Host and ports can be overridden (the e2e build points the ports at
 * a Toxiproxy in front of the emulators to simulate a poor connection). Each env
 * var is read literally so Expo can inline it into the bundle.
 */
export function emulatorConfig(defaults: EmulatorConfig): EmulatorConfig | undefined {
    if (process.env.EXPO_PUBLIC_FIREBASE_EMULATOR !== 'true') return undefined;
    return {
        // Android emulators reach the host machine via 10.0.2.2, not localhost.
        host: process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_HOST || defaults.host,
        firestorePort: portOrDefault(process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_FIRESTORE_PORT, defaults.firestorePort),
        authPort: portOrDefault(process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_AUTH_PORT, defaults.authPort),
        storagePort: portOrDefault(process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_STORAGE_PORT, defaults.storagePort),
    };
}

/** Build the Firebase backend, initialising the native SDK (+ emulators if requested). */
export async function createFirebaseSurveyService(): Promise<SurveyService> {
    const {
        initFirebase,
        setRepositoryLogger,
        getFirebaseAuth,
        DEFAULT_EMULATOR_CONFIG,
        FirebaseSurveyRepository,
        FirebaseLocationRepository,
        FirebaseSurveyorRepository,
        FirebaseObservationRepository,
        FirebaseMediaRepository,
        FirebaseMembershipGateway,
        FirebaseAppFlags,
    } = await import('@bapp/repository/firebase');
    const { onAuthStateChanged } = await import('@react-native-firebase/auth');

    setRepositoryLogger({
        log: (message) => logEvent(`[firebase] ${message}`),
        error: (error, context) => reportError(error, `[firebase] ${context}`),
    });

    const emulator = emulatorConfig(DEFAULT_EMULATOR_CONFIG);
    // Before initFirebase, so the first Auth/Firestore/Storage requests carry a
    // token. The Emulator Suite doesn't verify App Check, so skip it there.
    if (!emulator) await initAppCheck();
    await initFirebase({ emulator, nativeDebugLogs: !!emulator && process.env.EXPO_PUBLIC_FIRESTORE_DEBUG === "true" });
    onAuthStateChanged(getFirebaseAuth(), (user) => identifyUser(user?.uid ?? null));

    // config/flags.legacyCodes: whether 1.0's way of finding surveys (codes on
    // the survey document) is still supported. On until the switch-over.
    const flags = new FirebaseAppFlags();
    setAppSettings(flags);
    // Cached settings (e.g. a minimum version) apply from the first screen.
    await Promise.race([flags.refresh(), new Promise((resolve) => setTimeout(resolve, 3000))]);
    const surveyRepo = new FirebaseSurveyRepository({ legacyCodeFields: flags.legacyCodes });
    const locationRepo = new FirebaseLocationRepository();
    const surveyorRepo = new FirebaseSurveyorRepository();
    const observationRepo = new FirebaseObservationRepository();
    // TODO(rasterizer / Copilot E): constructed with NO rasterizer, and no Cloud
    // Function runs the server-deferred fallback, so every PDF/HEIC source stays
    // `status: 'processing'` with `renderRef: null` forever — it never becomes
    // displayable. Inject a concrete on-device `Rasterizer` here (a native PDF
    // renderer + HEIC transcoder — see the `Rasterizer` seam in
    // media/boundary-media.ts and firebase/README.md) OR deploy the documented
    // server writeback before enabling this backend with PDF/HEIC media. The
    // rasterizer is also what unblocks Copilot C (image-blank-on-replace).
    // Directly-renderable images (PNG/JPEG/WebP/GIF) already work without it.
    const mediaRepo = new FirebaseMediaRepository();

    // Re-enqueue any media whose upload didn't reach Storage before the app last
    // exited (killed mid-upload, or offline). Fire-and-forget so startup isn't
    // blocked; still-offline devices simply re-queue again next launch.
    void mediaRepo.resumePendingUploads().catch((error) => {
        reportError(error, '[firebase] failed to resume pending media uploads');
    });

    const service = new SurveyService(
        surveyRepo,
        locationRepo,
        surveyorRepo,
        observationRepo,
        mediaRepo,
        new FieldValidator(),
        new FirebaseMembershipGateway({ legacyLookup: flags.legacyCodes }),
        new SecureCodeDirectory(),
    );

    // Once signed in: fetch the flags, then (during the adoption window) join
    // the surveys this device used under 1.0. Fire-and-forget; retried next launch.
    const stopWaiting = onAuthStateChanged(getFirebaseAuth(), (user) => {
        if (!user) return;
        stopWaiting();
        void flags.refresh()
            .then(async () => {
                if (!flags.legacyCodes()) return;
                const { adopted, pending } = await adoptRecentSurveys(service);
                if (adopted || pending) logEvent(`[membership] adopted ${adopted} survey(s), ${pending} pending`);
            })
            .catch((error) => reportError(error, '[membership] adopting recent surveys failed'));
    });

    return service;
}
