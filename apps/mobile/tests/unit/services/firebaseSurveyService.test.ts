import { emulatorConfig, isFirebaseEnabled } from '@services/firebaseSurveyService';

const DEFAULTS = { host: 'localhost', firestorePort: 8080, authPort: 9099, storagePort: 9199 };
const ENV_KEYS = [
    'EXPO_PUBLIC_USE_FIREBASE',
    'EXPO_PUBLIC_FIREBASE_EMULATOR',
    'EXPO_PUBLIC_FIREBASE_EMULATOR_HOST',
    'EXPO_PUBLIC_FIREBASE_EMULATOR_FIRESTORE_PORT',
    'EXPO_PUBLIC_FIREBASE_EMULATOR_AUTH_PORT',
    'EXPO_PUBLIC_FIREBASE_EMULATOR_STORAGE_PORT',
] as const;

const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
});

afterAll(() => {
    for (const key of ENV_KEYS) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
    }
});

describe('isFirebaseEnabled', () => {
    it('is on only when EXPO_PUBLIC_USE_FIREBASE is "true"', () => {
        expect(isFirebaseEnabled()).toBe(false);
        process.env.EXPO_PUBLIC_USE_FIREBASE = 'true';
        expect(isFirebaseEnabled()).toBe(true);
    });
});

describe('emulatorConfig', () => {
    it('is undefined unless the emulator is requested', () => {
        expect(emulatorConfig(DEFAULTS)).toBeUndefined();
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR = 'false';
        expect(emulatorConfig(DEFAULTS)).toBeUndefined();
    });

    it('uses the defaults when no overrides are set', () => {
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR = 'true';
        expect(emulatorConfig(DEFAULTS)).toEqual(DEFAULTS);
    });

    it('applies host and port overrides', () => {
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR = 'true';
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_HOST = '10.0.2.2';
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_FIRESTORE_PORT = '18080';
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_AUTH_PORT = '19099';
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_STORAGE_PORT = '19199';
        expect(emulatorConfig(DEFAULTS)).toEqual({
            host: '10.0.2.2',
            firestorePort: 18080,
            authPort: 19099,
            storagePort: 19199,
        });
    });

    it('ignores ports that are not positive integers', () => {
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR = 'true';
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_FIRESTORE_PORT = 'abc';
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_AUTH_PORT = '-1';
        process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_STORAGE_PORT = '';
        expect(emulatorConfig(DEFAULTS)).toEqual(DEFAULTS);
    });
});
