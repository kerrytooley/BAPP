// Loads a rules set into the Firestore emulator and resets data between tests.
// RULES=adoption (firebase/firestore.rules, live while 1.0 and 1.1 coexist) or
// RULES=membership (firebase/firestore.membership.rules, after the switch-over).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { FIRESTORE_HOST, FIRESTORE_PORT, PROJECT_ID } from './devices';

export type RulesName = 'adoption' | 'membership';
const FILES: Record<RulesName, string> = {
  adoption: 'firestore.rules',
  membership: 'firestore.membership.rules',
};

export const RULES: RulesName = (process.env.RULES as RulesName) ?? 'membership';
if (!(RULES in FILES)) throw new Error(`RULES must be adoption or membership, not ${RULES}`);

export async function startRules(): Promise<RulesTestEnvironment> {
  const file = path.resolve(__dirname, '../../../../firebase', FILES[RULES]);
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(file, 'utf8'), host: FIRESTORE_HOST, port: FIRESTORE_PORT },
  });
}
