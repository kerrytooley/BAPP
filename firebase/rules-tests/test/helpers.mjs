// Shared helpers for the rules tests. Each test file starts its own test
// environment with the rules it exercises (FIRESTORE_RULES / STORAGE_RULES
// override them, which the mutation script uses).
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
export const PROJECT_ID = 'demo-bapp-rules';

const FIREBASE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rulesText = (file) => readFileSync(path.resolve(FIREBASE_DIR, file), 'utf8');

export async function startEnv({ firestoreRules, storageRules }) {
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: rulesText(process.env.FIRESTORE_RULES ?? firestoreRules), host: '127.0.0.1', port: 18580 },
    storage: { rules: rulesText(process.env.STORAGE_RULES ?? storageRules), host: '127.0.0.1', port: 18599 },
  });
}

export const randomCode = () => {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(randomBytes(6), (b) => alphabet[b % alphabet.length]).join('');
};
export const sidFor = (uid, nonce) => createHash('sha256').update(`${uid}/${nonce}`).digest('hex').slice(0, 32);
export const ts = (msFromNow) => Timestamp.fromMillis(Date.now() + msFromNow);
export const newNonce = () => randomBytes(12).toString('hex');
