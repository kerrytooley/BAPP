// Stand-in for @react-native-firebase/auth: the current test device's identity.
import { currentDevice, type Device } from '../devices';

type User = { uid: string };
const auths = new WeakMap<Device, { readonly currentUser: User | null }>();

export function getAuth() {
  const device = currentDevice();
  let auth = auths.get(device);
  if (!auth) {
    auth = {
      get currentUser() {
        return device.uid ? { uid: device.uid } : null;
      },
    };
    auths.set(device, auth);
  }
  return auth;
}

export function onAuthStateChanged(_auth: unknown, listener: (user: User | null) => void): () => void {
  const device = currentDevice();
  device.authListeners.add(listener);
  queueMicrotask(() => listener(device.uid ? { uid: device.uid } : null));
  return () => device.authListeners.delete(listener);
}

export async function signInAnonymously(): Promise<void> {}
export function connectAuthEmulator(): void {}
export type FirebaseAuthTypes = { Module: ReturnType<typeof getAuth> };
