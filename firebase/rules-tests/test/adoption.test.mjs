// The adoption window: the rules that are live while 1.0 and 1.1 clients both
// exist. fixtures/firestore.v1.rules is a frozen copy of what's deployed today;
// firestore.rules (the adoption rules) must be deployed before 1.1 ships.
// These tests prove that deploying the adoption rules changes nothing for 1.0,
// and that 1.1 works under them.
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { DAY, FieldValue, Timestamp, newNonce, randomCode, sidFor, startEnv, ts } from './helpers.mjs';

const RULE_SETS = [
  { name: 'live v1 rules', firestoreRules: 'rules-tests/fixtures/firestore.v1.rules', storageRules: 'rules-tests/fixtures/storage.v1.rules' },
  { name: 'adoption rules', firestoreRules: 'firestore.rules', storageRules: 'storage.rules' },
];

/** What 1.1 writes when it creates a survey. */
function create11Batch(d, uid) {
  const nonce = newNonce();
  const sid = sidFor(uid, nonce);
  const adminCode = randomCode();
  const surveyorCode = randomCode();
  const expiresAt = ts(180 * DAY);
  const b = d.batch();
  b.set(d.doc(`surveys/${sid}`), {
    adminUids: [uid], memberUids: [uid], createdBy: uid, sidNonce: nonce, expiresAt,
    adminCode, surveyorCode, status: 'draft', updatedAt: Timestamp.now(),
  });
  b.set(d.doc(`surveys/${sid}/private/codes`), { adminCode, surveyorCode, expiresAt });
  b.set(d.doc(`joinCodes/${adminCode}`), { surveyId: sid, role: 'admin', expiresAt });
  b.set(d.doc(`joinCodes/${surveyorCode}`), { surveyId: sid, role: 'surveyor', expiresAt });
  return { b, sid, adminCode, surveyorCode, expiresAt };
}

for (const rules of RULE_SETS) {
  describe(rules.name, () => {
    let env;
    beforeAll(async () => { env = await startEnv(rules); });
    afterAll(async () => { await env?.cleanup(); });
    beforeEach(async () => { await env.clearFirestore(); await env.clearStorage(); });
    const db = (u) => (u ? env.authenticatedContext(u).firestore() : env.unauthenticatedContext().firestore());
    const st = (u) => (u ? env.authenticatedContext(u).storage() : env.unauthenticatedContext().storage());

    describe('1.0 clients keep working', () => {
      it('any signed-in user reads and writes any survey and its children', async () => {
        await assertSucceeds(db('alice').doc('surveys/s1').set({ adminCode: 'aaaaaa', surveyorCode: 'bbbbbb' }));
        await assertSucceeds(db('bob').doc('surveys/s1').get());
        await assertSucceeds(db('bob').doc('surveys/s1/observations/o1').set({ n: 1 }));
        await assertSucceeds(db('eve').doc('surveys/s1').update({ name: 'x' }));
        await assertSucceeds(db('eve').doc('surveys/s1/observations/o1').delete());
      });
      it('finds a survey by code with a query', async () => {
        await assertSucceeds(db('alice').doc('surveys/s1').set({ adminCode: 'aaaaaa', surveyorCode: 'bbbbbb' }));
        await assertSucceeds(db('bob').collection('surveys').where('surveyorCode', '==', 'bbbbbb').get());
        await assertSucceeds(db('bob').collection('surveys').where('adminCode', '==', 'aaaaaa').get());
      });
      it('uses collection-group reads for id-only lookups', async () => {
        await assertSucceeds(db('bob').collectionGroup('observations').where('locationId', '==', 'l1').get());
        await assertSucceeds(db('bob').collectionGroup('locations').get());
        await assertSucceeds(db('bob').collectionGroup('surveyors').get());
      });
      it('reads and writes media at the legacy paths', async () => {
        const p = 'locations/l1/frontView/x.jpg';
        await assertSucceeds(st('alice').ref(p).put(new Uint8Array([1]), { contentType: 'image/jpeg' }));
        await assertSucceeds(st('bob').ref(p).getMetadata());
      });
      it('can find a survey that 1.1 created (legacy code fields are kept)', async () => {
        const s = create11Batch(db('alice'), 'alice');
        await env.withSecurityRulesDisabled(async (c) => {
          await c.firestore().doc(`surveys/${s.sid}`).set({ adminCode: s.adminCode, surveyorCode: s.surveyorCode, memberUids: ['alice'] });
        });
        await assertSucceeds(db('bob').collection('surveys').where('surveyorCode', '==', s.surveyorCode).get());
      });
      it('denies unauthenticated access', async () => {
        await assertFails(db(null).doc('surveys/s1').get());
        await assertFails(st(null).ref('locations/l1/x.jpg').getMetadata());
      });
    });
  });
}

describe('live v1 rules: why the adoption rules must be deployed before 1.1 ships', () => {
  let env;
  beforeAll(async () => { env = await startEnv(RULE_SETS[0]); });
  afterAll(async () => { await env?.cleanup(); });
  it('rejects the whole 1.1 create batch, because joinCodes is closed', async () => {
    await assertFails(create11Batch(env.authenticatedContext('alice').firestore(), 'alice').b.commit());
  });
});

describe('adoption rules: 1.1 clients', () => {
  let env;
  beforeAll(async () => { env = await startEnv(RULE_SETS[1]); });
  afterAll(async () => { await env?.cleanup(); });
  beforeEach(async () => { await env.clearFirestore(); });
  const db = (u) => (u ? env.authenticatedContext(u).firestore() : env.unauthenticatedContext().firestore());

  it('accepts the 1.1 create batch', async () => {
    await assertSucceeds(create11Batch(db('alice'), 'alice').b.commit());
  });
  it('rejects a create batch whose code is taken (collision), as the membership rules do', async () => {
    const s = create11Batch(db('alice'), 'alice');
    await assertSucceeds(s.b.commit());
    const d = db('carol');
    const b = d.batch();
    b.set(d.doc('surveys/other'), { memberUids: ['carol'] });
    b.set(d.doc(`joinCodes/${s.adminCode}`), { surveyId: 'other', role: 'admin', expiresAt: s.expiresAt });
    await assertFails(b.commit());
  });
  it('looks up a code by exact value, never by listing', async () => {
    const s = create11Batch(db('alice'), 'alice');
    await assertSucceeds(s.b.commit());
    await assertSucceeds(db('bob').doc(`joinCodes/${s.surveyorCode}`).get());
    await assertFails(db('bob').collection('joinCodes').get());
    await assertFails(db(null).doc(`joinCodes/${s.surveyorCode}`).get());
  });
  it('accepts the 1.1 join batch', async () => {
    const s = create11Batch(db('alice'), 'alice');
    await assertSucceeds(s.b.commit());
    const d = db('bob');
    const b = d.batch();
    b.set(d.doc(`surveys/${s.sid}/joins/bob`), { code: s.surveyorCode, expiresAt: s.expiresAt });
    b.update(d.doc(`surveys/${s.sid}`), { memberUids: FieldValue.arrayUnion('bob'), updatedAt: Timestamp.now() });
    await assertSucceeds(b.commit());
  });
  it('accepts the 1.1 code swap batch', async () => {
    const s = create11Batch(db('alice'), 'alice');
    await assertSucceeds(s.b.commit());
    const d = db('alice');
    const [na, ns] = [randomCode(), randomCode()];
    const b = d.batch();
    b.delete(d.doc(`joinCodes/${s.adminCode}`));
    b.delete(d.doc(`joinCodes/${s.surveyorCode}`));
    b.set(d.doc(`joinCodes/${na}`), { surveyId: s.sid, role: 'admin', expiresAt: s.expiresAt });
    b.set(d.doc(`joinCodes/${ns}`), { surveyId: s.sid, role: 'surveyor', expiresAt: s.expiresAt });
    b.set(d.doc(`surveys/${s.sid}/private/codes`), { adminCode: na, surveyorCode: ns, expiresAt: s.expiresAt });
    b.update(d.doc(`surveys/${s.sid}`), { adminCode: na, surveyorCode: ns });
    await assertSucceeds(b.commit());
  });
  it('rejects malformed joinCodes', async () => {
    await assertFails(db('alice').doc('joinCodes/ABCDEF').set({ surveyId: 's', role: 'admin', expiresAt: ts(DAY) }));
    await assertFails(db('alice').doc('joinCodes/abcdef').set({ surveyId: 's', role: 'owner', expiresAt: ts(DAY) }));
    await assertFails(db('alice').doc('joinCodes/abcdef').set({ surveyId: 's', role: 'admin', extra: 1 }));
  });
  it('lets a signed-in device read app settings, and nobody write them', async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc('config/flags').set({ legacyCodes: true }));
    await assertSucceeds(db('alice').doc('config/flags').get());
    await assertFails(db(null).doc('config/flags').get());
    await assertFails(db('alice').doc('config/flags').set({ legacyCodes: false }));
    await assertFails(db('alice').collection('config').get());
  });
});
