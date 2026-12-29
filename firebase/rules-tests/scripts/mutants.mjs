// Mutation check for the membership rules: weaken one guard at a time and check
// the test suite notices (at least one test fails). A mutant that survives means
// a guard is untested or unnecessary. Run inside the emulators:
//   pnpm --filter @bapp/rules-tests mutants
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const firebaseDir = path.resolve(here, '../..');
const outDir = path.resolve(here, '../.mutants');
const base = readFileSync(path.join(firebaseDir, 'firestore.membership.rules'), 'utf8');

// [label, find, replace, redundantBecause?] or [label, [[find, replace], ...]].
// A guard marked redundant is defence in depth: another rule also enforces it, so
// its mutant is expected to survive.
const MUTANTS = [
  ['create: any adminUids', 'request.resource.data.adminUids == [uid()]', 'true'],
  ['create: any memberUids', 'request.resource.data.memberUids == [uid()]', 'true'],
  ['create: createdBy unchecked', 'request.resource.data.createdBy == uid()', 'true'],
  ['create: id not bound to creator', '&& sidBoundTo(uid(), request.resource.data.sidNonce)', ''],
  ['create: expiry unchecked', '&& validExpiryOnCreate(request.resource.data.expiresAt)', ''],
  ['create: codes doc optional', '&& existsAfter(codesPath());', ';'],
  ['join: extra fields allowed', ".hasOnly(['memberUids', 'adminUids', 'updatedAt'])", ".hasAll([])"],
  ['join: code may belong to another survey', '&& jc.surveyId == sid', '', 'also enforced by the joins/{uid} rule'],
  ['join: any members', '&& after.memberUids == wantMembers', ''],
  ['join: any admins', '&& after.adminUids == wantAdmins', ''],
  ['join: no member cap', '&& after.memberUids.size() <= 100', ''],
  ['admin: expiry may rise', 'after.expiresAt <= before.expiresAt', 'true'],
  ['admin: createdBy may change', 'after.createdBy == before.createdBy', 'true'],
  ['admin: removal without new codes', [['&& codesAfter.adminCode != codesBefore.adminCode', ''], ['&& codesAfter.surveyorCode != codesBefore.surveyorCode', '']]],
  ['admin: last admin removable', '&& after.adminUids.size() >= 1', '', 'also enforced: the new joinCodes must be written by a post-batch admin'],
  ['admin: members may be added', 'before.memberUids.toSet().hasAll(after.memberUids)', 'true'],
  ['member: any field', ".hasOnly(['startWeather', 'endWeather', 'status', 'updatedAt'])", '.hasAll([])'],
  ['member: any status', "&& (after.status == before.status || after.status == 'completed')", ''],
  ['survey: anyone reads', 'allow get: if isMember();', 'allow get: if signedIn();'],
  ['survey: members delete', "allow delete: if signedIn() && uid() in resource.data.adminUids;", 'allow delete: if signedIn() && uid() in resource.data.memberUids;'],
  ['codes: members read', "allow get: if docId == 'codes' && isAdmin();", "allow get: if docId == 'codes' && isMember();"],
  ['codes: old joinCodes may remain', "&& !existsAfter(/databases/$(database)/documents/joinCodes/$(resource.data.adminCode))", ''],
  ['codes: shape unchecked', '&& codeMaps(d.adminCode, \'admin\') && codeMaps(d.surveyorCode, \'surveyor\')', ''],
  ['joins: for someone else', "allow create, update: if signedIn() && uid() == joinUid", 'allow create, update: if signedIn()'],
  ['joins: may outlive survey', '&& request.resource.data.expiresAt <= surveyAfter().expiresAt\n          && get(', '\n          && get('],
  ['joins: others read', 'allow get: if signedIn() && uid() == joinUid;', 'allow get: if signedIn();'],
  ['children: may outlive survey', 'e is timestamp && e <= survey().expiresAt', 'e is timestamp'],
  ['children: expiry may rise', '&& (resource == null || e <= resource.data.expiresAt)', ''],
  ['children: strangers write', "allow create, update: if isMember() && childExpiryOk();\n        allow delete: if isMember()", "allow create, update: if signedIn() && childExpiryOk();\n        allow delete: if isMember()"],
  ['joinCodes: listable', "allow list: if false;\n      // A create", "allow list: if signedIn();\n      // A create"],
  ['joinCodes: overwritable', "allow update: if false;\n      allow delete", "allow update: if signedIn();\n      allow delete"],
  ['joinCodes: for any survey', '&& uid() in getAfter(target()).data.adminUids', '', "also enforced: the code must match the target's private/codes, which only its admins write"],
  ['joinCodes: unmatched code', "&& codesAfter(request.resource.data.surveyId)[", "&& true || codesAfter(request.resource.data.surveyId)["],
  ['config: writable', "      allow list, write: if false;\n    }\n\n    // code", "      allow list: if false;\n      allow write: if signedIn();\n    }\n\n    // code"],
  ['config: readable signed out', "match /config/{docId} {\n      allow get: if request.auth != null;", "match /config/{docId} {\n      allow get: if true;"],
];

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
let survivors = 0;
for (const [i, entry] of MUTANTS.entries()) {
  const [label] = entry;
  const edits = Array.isArray(entry[1]) ? entry[1] : [[entry[1], entry[2]]];
  const redundant = Array.isArray(entry[1]) ? undefined : entry[3];
  let text = base;
  const missing = edits.find(([find]) => !text.includes(find));
  if (missing) {
    console.log(`?? ${label}: pattern not found (update the mutant list)`);
    survivors++;
    continue;
  }
  for (const [find, replace] of edits) text = text.replace(find, replace);
  const file = path.join(outDir, `mutant-${i}.rules`);
  writeFileSync(file, text);
  const run = spawnSync('npx', ['vitest', 'run', '--no-file-parallelism', 'test/membership.test.mjs'], {
    cwd: path.resolve(here, '..'),
    env: { ...process.env, FIRESTORE_RULES: path.relative(firebaseDir, file) },
    encoding: 'utf8',
  });
  const killed = run.status !== 0;
  if (killed) console.log(`killed    ${label}`);
  else if (redundant) console.log(`redundant ${label} (${redundant})`);
  else { survivors++; console.log(`SURVIVED  ${label}`); }
}
rmSync(outDir, { recursive: true, force: true });
console.log(`\n${survivors} unexpected survivor(s) out of ${MUTANTS.length} mutants`);
process.exit(survivors ? 1 : 0);
