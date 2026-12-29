// Mutation check for the membership rules: weaken one guard at a time and check
// the test suite notices (at least one test fails). A mutant that survives means
// a guard is untested or unnecessary. Run inside the emulators:
//   pnpm --filter @bapp/rules-tests mutants
//
// Each mutant gets a small test file that runs the membership suite against its
// rules in its own emulator project, so one Vitest run tests them all side by
// side. A mutant is caught at its first failing test; the rest are skipped.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { startVitest } from 'vitest/node';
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

// The unmutated rules run alongside as a control: if they fail, a failure
// tells us nothing about the mutants.
const CONTROL = 'control';
const runs = [{ label: CONTROL, text: base }];
let survivors = 0;
for (const entry of MUTANTS) {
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
  runs.push({ label, redundant, text });
}

// The mutants only change the Firestore rules. Storage can't take part side by
// side: the Storage emulator has one ruleset for every project, and its
// firestore.get() calls read the default project. The normal suite covers it.
const STORAGE_SUITE = 'storage (cross-service firestore.get)';

const suite = path.relative(outDir, path.resolve(here, '../test/membership.test.mjs'));
for (const [i, run] of runs.entries()) {
  const rules = path.join(outDir, `mutant-${i}.rules`);
  writeFileSync(rules, run.text);
  run.file = path.join(outDir, `mutant-${i}.test.mjs`);
  writeFileSync(run.file, `// ${run.label}
import { beforeEach } from 'vitest';
process.env.FIRESTORE_RULES = ${JSON.stringify(path.relative(firebaseDir, rules))};
process.env.RULES_PROJECT_ID = 'demo-bapp-rules-m${i}';
process.env.RULES_NO_STORAGE = '1';
const STORAGE_SUITE = ${JSON.stringify(STORAGE_SUITE)};
let caught = false;
beforeEach((ctx) => {
  if (caught || ctx.task.suite?.name === STORAGE_SUITE) ctx.skip();
  ctx.onTestFailed(() => { caught = true; });
});
await import(${JSON.stringify(`./${suite}`)});
`);
}

const vitest = await startVitest('test', [], {
  root: path.resolve(here, '..'),
  include: ['.mutants/*.test.mjs'],
  watch: false,
  reporters: [{}],
  ...(process.env.MUTANT_WORKERS && { maxWorkers: Number(process.env.MUTANT_WORKERS), minWorkers: 1 }),
});
const files = new Map(vitest.state.getFiles().map((f) => [f.filepath, f]));
await vitest.close();

// A test that failed means the suite caught the mutant. Anything else that
// went wrong (the file didn't load, a hook threw) says nothing about the rules.
const tests = (task) => (task.tasks ?? []).flatMap((t) => (t.type === 'test' ? [t] : tests(t)));
let broken = 0;
for (const run of runs) {
  const file = files.get(run.file);
  const failed = file ? tests(file).filter((t) => t.result?.state === 'fail') : [];
  const errors = [...(file?.result?.errors ?? []), ...(file ? tests(file).length === 0 ? ['no tests ran'] : [] : ['not run'])];
  if (run.label === CONTROL) {
    if (failed.length || errors.length) {
      broken++;
      console.log(`CONTROL FAILED: the unmutated rules should pass (${failed.map((t) => t.name).join('; ') || errors.map(String).join('; ')})`);
    }
    continue;
  }
  if (errors.length && !failed.length) {
    broken++;
    console.log(`ERROR     ${run.label}: ${errors.map((e) => e.message ?? String(e)).join('; ')}`);
  } else if (failed.length) console.log(`killed    ${run.label}  [${failed[0].name}]`);
  else if (run.redundant) console.log(`redundant ${run.label} (${run.redundant})`);
  else { survivors++; console.log(`SURVIVED  ${run.label}`); }
}
rmSync(outDir, { recursive: true, force: true });
console.log(`\n${survivors} unexpected survivor(s) out of ${MUTANTS.length} mutants${broken ? `, ${broken} run(s) broken` : ''}`);
process.exit(survivors || broken ? 1 : 0);
