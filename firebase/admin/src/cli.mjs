#!/usr/bin/env node
// Usage: node src/cli.mjs <migration> --project <id> [--bucket <name>] [--apply] [--value true|false]
// Dry run unless --apply. Uses Application Default Credentials, or the
// emulators when FIRESTORE_EMULATOR_HOST / FIREBASE_STORAGE_EMULATOR_HOST are set.
import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { MIGRATIONS } from './migrations.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: 'string' },
    bucket: { type: 'string' },
    apply: { type: 'boolean', default: false },
    value: { type: 'string' },
  },
});

const name = positionals[0];
if (!MIGRATIONS[name] || !values.project) {
  console.error(`usage: bapp-migrate <${Object.keys(MIGRATIONS).join('|')}> --project <id> [--bucket <name>] [--apply]`);
  process.exit(2);
}

const target = process.env.FIRESTORE_EMULATOR_HOST ? `emulator ${process.env.FIRESTORE_EMULATOR_HOST}` : 'LIVE';
console.log(`${name} on ${values.project} (${target}) — ${values.apply ? 'APPLYING' : 'dry run'}`);

const app = initializeApp({ projectId: values.project, storageBucket: values.bucket ?? `${values.project}.firebasestorage.app` });
const report = await MIGRATIONS[name]({
  db: getFirestore(app),
  bucket: getStorage(app).bucket(),
  apply: values.apply,
  value: values.value === undefined ? undefined : values.value === 'true',
});
console.log(JSON.stringify(report, null, 2));
if (!values.apply) console.log('Nothing was changed. Re-run with --apply to make these changes.');
