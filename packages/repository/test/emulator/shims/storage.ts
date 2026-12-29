// Storage isn't exercised by these tests (media is unit-tested with mocks);
// firebase-app.ts only needs these names to exist.
export function getStorage() {
  return {};
}
export function connectStorageEmulator(): void {}
export async function setMaxOperationRetryTime(): Promise<void> {}
export async function setMaxDownloadRetryTime(): Promise<void> {}
export async function setMaxUploadRetryTime(): Promise<void> {}
export function ref(): never {
  throw new Error('Storage is not available in the repository emulator tests');
}
export const uploadBytesResumable = ref;
export const getDownloadURL = ref;
export const deleteObject = ref;
export const listAll = ref;
export type FirebaseStorageTypes = { Module: unknown; Reference: unknown };
