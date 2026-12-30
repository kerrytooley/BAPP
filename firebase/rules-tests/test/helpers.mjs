// Shared helpers for the rules tests. Each test file starts its own test
// environment with the rules it exercises. FIRESTORE_RULES / STORAGE_RULES
// override them and RULES_PROJECT_ID the project, which the mutation script
// uses to run many rule variants side by side (the emulators keep each
// project's rules and data apart).
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import 'firebase/compat/storage';

export const { Timestamp, FieldValue } = firebase.firestore;
export const DAY = 86400 * 1000;

const FIREBASE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rulesText = (file) => readFileSync(path.resolve(FIREBASE_DIR, file), 'utf8');

export async function startEnv({ firestoreRules, storageRules }) {
  // The Storage emulator has one ruleset shared by every project, so runs side
  // by side (RULES_NO_STORAGE, set by the mutation script) leave it alone.
  const noStorage = !!process.env.RULES_NO_STORAGE;
  const env = await initializeTestEnvironment({
    projectId: process.env.RULES_PROJECT_ID ?? 'demo-bapp-rules',
    firestore: { rules: rulesText(process.env.FIRESTORE_RULES ?? firestoreRules), host: '127.0.0.1', port: 18580 },
    ...(!noStorage && { storage: { rules: rulesText(process.env.STORAGE_RULES ?? storageRules), host: '127.0.0.1', port: 18599 } }),
  });
  if (noStorage) env.clearStorage = async () => { };
  return env;
}

export const randomCode = () => {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(randomBytes(6), (b) => alphabet[b % alphabet.length]).join('');
};
export const sidFor = (uid, nonce) => createHash('sha256').update(`${uid}/${nonce}`).digest('hex').slice(0, 32);
export const ts = (msFromNow) => Timestamp.fromMillis(Date.now() + msFromNow);
export const newNonce = () => randomBytes(12).toString('hex');
