// Simulated devices for the emulator-backed repository tests. Each device is its
// own Firebase JS SDK app (own cache, own network switch) signed in as one
// anonymous uid via an emulator mock token. The @react-native-firebase shims
// resolve getFirestore()/getAuth() to whichever device is current.
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  disableNetwork,
  enableNetwork,
  getFirestore,
  terminate,
  waitForPendingWrites,
  type Firestore,
} from 'firebase/firestore';

export const PROJECT_ID = 'demo-bapp-repository';
export const FIRESTORE_HOST = '127.0.0.1';
export const FIRESTORE_PORT = 18680;

export interface Device {
  uid: string | null;
  app: FirebaseApp;
  db: Firestore;
  authListeners: Set<(user: { uid: string } | null) => void>;
}

let counter = 0;
let current: Device | null = null;
const all = new Set<Device>();

export function createDevice(uid: string | null): Device {
  const app = initializeApp({ projectId: PROJECT_ID, apiKey: 'fake' }, `device-${++counter}`);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT, uid ? { mockUserToken: { user_id: uid, sub: uid } } : undefined);
  const device: Device = { uid, app, db, authListeners: new Set() };
  all.add(device);
  return device;
}

/** Make `device` the one the repositories (via the shims) talk to. */
export function use(device: Device): Device {
  current = device;
  return device;
}

export function currentDevice(): Device {
  if (!current) throw new Error('No current device: call use(createDevice(uid)) first');
  return current;
}

/** Complete a sign-in that hadn't finished (first launch). */
export function finishSignIn(device: Device, uid: string): void {
  device.uid = uid;
  for (const listener of device.authListeners) listener({ uid });
}

export const goOffline = (device: Device) => disableNetwork(device.db);
export const goOnline = (device: Device) => enableNetwork(device.db);

/** Wait for every queued write on the device to reach the server (or be rejected). */
export const synced = (device: Device) => waitForPendingWrites(device.db);

export async function destroyAllDevices(): Promise<void> {
  for (const device of all) {
    await terminate(device.db).catch(() => undefined);
    await deleteApp(device.app).catch(() => undefined);
  }
  all.clear();
  current = null;
}
