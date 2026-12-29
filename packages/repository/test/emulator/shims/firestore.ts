// Stand-in for @react-native-firebase/firestore: the Firebase JS SDK has the
// same modular API, so the repositories run unchanged against the emulator.
export * from 'firebase/firestore';
import { currentDevice } from '../devices';

export function getFirestore() {
  return currentDevice().db;
}

/** RNFB is emulator-wired by firebase-app.ts; the test devices already are. */
export function connectFirestoreEmulator(): void {}

export type { FirebaseFirestoreTypes } from './types';
