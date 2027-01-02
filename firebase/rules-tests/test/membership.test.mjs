// Attacker-style tests for firestore.membership.rules + storage.membership.rules.
// See FIREBASE_ARCHITECTURE.md, "Survey membership" and "Security rules".
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { DAY, FieldValue, Timestamp, newNonce, randomCode, sidFor, startEnv, ts } from './helpers.mjs';

let env;
beforeAll(async () => {
  env = await startEnv({ firestoreRules: 'firestore.membership.rules', storageRules: 'storage.membership.rules' });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); await env.clearStorage(); });

const db = (u) => (u ? env.authenticatedContext(u).firestore() : env.unauthenticatedContext().firestore());
const st = (u) => (u ? env.authenticatedContext(u).storage() : env.unauthenticatedContext().storage());

function createBatch(d, uid, opts = {}) {
  const nonce = opts.nonce ?? newNonce();
  const sid = opts.sid ?? sidFor(uid, nonce);
  const adminCode = opts.adminCode ?? randomCode();
  let surveyorCode = opts.surveyorCode ?? randomCode();
  if (surveyorCode === adminCode) surveyorCode = randomCode();
  const expiresAt = opts.expiresAt === 'missing' ? null : (opts.expiresAt ?? ts(100 * DAY));
  const b = d.batch();
  b.set(d.doc(`surveys/${sid}`), {
    name: 'Bat walk', postcode: 'AB1 2CD', status: 'draft', startWeather: null, endWeather: null,
    adminUids: opts.adminUids ?? [uid], memberUids: opts.memberUids ?? [uid],
    createdBy: uid, sidNonce: nonce, expiresAt, updatedAt: Timestamp.now(),
    ...(opts.extra ?? {}),
  });
  if (!opts.skipCodes) b.set(d.doc(`surveys/${sid}/private/codes`), { adminCode, surveyorCode, expiresAt });
  if (!opts.skipJoinCodes) {
    b.set(d.doc(`joinCodes/${adminCode}`), { surveyId: opts.jcSid ?? sid, role: 'admin', expiresAt });
    b.set(d.doc(`joinCodes/${surveyorCode}`), { surveyId: opts.jcSid ?? sid, role: 'surveyor', expiresAt });
  }
  return { b, sid, adminCode, surveyorCode, expiresAt, nonce };
}

async function createSurvey(uid = 'alice', opts = {}) {
  const s = createBatch(db(uid), uid, opts);
  await assertSucceeds(s.b.commit());
  return s;
}

function joinBatch(d, uid, sid, c, { asAdmin = false, expiresAt, extra = {}, memberUnion = [uid] } = {}) {
  const b = d.batch();
  b.set(d.doc(`surveys/${sid}/joins/${uid}`), { code: c, expiresAt });
  const upd = { memberUids: FieldValue.arrayUnion(...memberUnion), updatedAt: Timestamp.now(), ...extra };
  if (asAdmin) upd.adminUids = FieldValue.arrayUnion(uid);
  b.update(d.doc(`surveys/${sid}`), upd);
  return b;
}

async function join(uid, s, role = 'surveyor') {
  const c = role === 'admin' ? s.adminCode : s.surveyorCode;
  await assertSucceeds(joinBatch(db(uid), uid, s.sid, c, { asAdmin: role === 'admin', expiresAt: s.expiresAt }).commit());
}

function swapBatch(d, s, { removeUids = [], newAdmin = randomCode(), newSurveyor = randomCode(), deleteOld = true } = {}) {
  const b = d.batch();
  if (removeUids.length) {
    b.update(d.doc(`surveys/${s.sid}`), {
      memberUids: FieldValue.arrayRemove(...removeUids), adminUids: FieldValue.arrayRemove(...removeUids),
    });
  }
  if (deleteOld) {
    b.delete(d.doc(`joinCodes/${s.adminCode}`));
    b.delete(d.doc(`joinCodes/${s.surveyorCode}`));
  }
  b.set(d.doc(`joinCodes/${newAdmin}`), { surveyId: s.sid, role: 'admin', expiresAt: s.expiresAt });
  b.set(d.doc(`joinCodes/${newSurveyor}`), { surveyId: s.sid, role: 'surveyor', expiresAt: s.expiresAt });
  b.set(d.doc(`surveys/${s.sid}/private/codes`), { adminCode: newAdmin, surveyorCode: newSurveyor, expiresAt: s.expiresAt });
  return { b, newAdmin, newSurveyor };
}

/** A survey as the membership backfill leaves one created before the membership model. */
async function seedLegacySurvey({ id = 'legacySurveyRandomId1', adminCode = randomCode(), surveyorCode = randomCode() } = {}) {
  const expiresAt = ts(100 * DAY);
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore();
    await f.doc(`surveys/${id}`).set({
      name: 'Old survey', status: 'active', adminCode, surveyorCode,
      memberUids: [], adminUids: [], createdBy: null, sidNonce: null, expiresAt, updatedAt: Timestamp.now(),
    });
    await f.doc(`surveys/${id}/private/codes`).set({ adminCode, surveyorCode, expiresAt });
    await f.doc(`joinCodes/${adminCode}`).set({ surveyId: id, role: 'admin', expiresAt });
    await f.doc(`joinCodes/${surveyorCode}`).set({ surveyId: id, role: 'surveyor', expiresAt });
    await f.doc(`surveys/${id}/observations/o1`).set({ n: 1, expiresAt });
  });
  return { sid: id, adminCode, surveyorCode, expiresAt };
}

// ---------------------------------------------------------------- Create
describe('flow 1: create a survey (one offline batch)', () => {
  it('creator can create survey + private/codes + 2 joinCodes atomically', async () => {
    const s = await createSurvey('alice');
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}`).get());
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}/private/codes`).get());
  });
  it('accepts the legacy code fields that 1.1 still writes during adoption', async () => {
    await createSurvey('alice', { extra: { adminCode: 'aaaaaa', surveyorCode: 'bbbbbb' } });
  });
  it('rejects create listing other uids as members/admins', async () => {
    await assertFails(createBatch(db('mallory'), 'mallory', { memberUids: ['mallory', 'victim'] }).b.commit());
    await assertFails(createBatch(db('mallory'), 'mallory', { adminUids: ['victim'], memberUids: ['victim'] }).b.commit());
  });
  it('rejects create listing extra admins, or another creator', async () => {
    await assertFails(createBatch(db('mallory'), 'mallory', { adminUids: ['mallory', 'victim'] }).b.commit());
    const d = db('mallory');
    const s = createBatch(d, 'mallory');
    s.b.set(d.doc(`surveys/${s.sid}`), {
      adminUids: ['mallory'], memberUids: ['mallory'], createdBy: 'victim', sidNonce: s.nonce, expiresAt: s.expiresAt,
    });
    await assertFails(s.b.commit());
  });
  it('rejects unauthenticated create', async () => {
    await assertFails(createBatch(db(null), 'alice').b.commit());
  });
  it('rejects create without private/codes, or without joinCodes', async () => {
    await assertFails(createBatch(db('alice'), 'alice', { skipCodes: true, skipJoinCodes: true }).b.commit());
    await assertFails(createBatch(db('alice'), 'alice', { skipJoinCodes: true }).b.commit());
  });
  it('rejects an id not bound to the creator (resurrection guard)', async () => {
    await assertFails(createBatch(db('alice'), 'alice', { sid: 'arbitrarySurveyId0000' }).b.commit());
    await assertFails(createBatch(db('mallory'), 'mallory', { sid: sidFor('alice', 'n'.repeat(16)), nonce: 'n'.repeat(16) }).b.commit());
    await assertFails(createBatch(db('alice'), 'alice', { nonce: 'short' }).b.commit());
  });
  it('rejects a former member re-creating a deleted survey at the same id', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    const d = db('alice');
    await assertSucceeds(d.doc(`surveys/${s.sid}/observations/o1`).set({ n: 1, expiresAt: s.expiresAt }));
    await assertSucceeds(d.doc(`surveys/${s.sid}`).delete()); // children left behind
    await assertFails(createBatch(db('bob'), 'bob', { sid: s.sid, nonce: s.nonce }).b.commit());
    await assertFails(db('bob').doc(`surveys/${s.sid}/observations/o1`).get());
  });
  it('code collision: the whole create batch is rejected', async () => {
    const s = await createSurvey('alice');
    const r = createBatch(db('carol'), 'carol', { adminCode: s.adminCode });
    await assertFails(r.b.commit());
    let exists;
    await env.withSecurityRulesDisabled(async (c) => {
      exists = [(await c.firestore().doc(`surveys/${r.sid}`).get()).exists,
        (await c.firestore().doc(`joinCodes/${r.surveyorCode}`).get()).exists];
    });
    expect(exists).toEqual([false, false]);
  });
  it('expiresAt: capped at now + 181 days, must be in the future, required', async () => {
    await assertFails(createBatch(db('alice'), 'alice', { expiresAt: ts(182 * DAY) }).b.commit());
    await assertFails(createBatch(db('alice'), 'alice', { expiresAt: ts(-1000) }).b.commit());
    await assertFails(createBatch(db('alice'), 'alice', { expiresAt: 'missing' }).b.commit());
    // A device clock 2 minutes fast with a client using exactly 181 days is rejected,
    // which is why the app uses 180 days.
    await assertFails(createBatch(db('alice'), 'alice', { expiresAt: ts(181 * DAY + 120000) }).b.commit());
    await assertSucceeds(createBatch(db('alice'), 'alice', { expiresAt: ts(180 * DAY) }).b.commit());
  });
  it('joinCodes cannot point at a survey you do not administer', async () => {
    const s = await createSurvey('alice');
    const d = db('mallory');
    await assertFails(d.doc('joinCodes/zzzzzz').set({ surveyId: s.sid, role: 'admin', expiresAt: s.expiresAt }));
    await assertFails(createBatch(d, 'mallory', { jcSid: s.sid }).b.commit());
  });
  it('joinCodes cannot be overwritten, hijacked or deleted by others', async () => {
    const s = await createSurvey('alice');
    const m = await createSurvey('mallory');
    const d = db('mallory');
    await assertFails(d.doc(`joinCodes/${s.adminCode}`).set({ surveyId: m.sid, role: 'admin', expiresAt: m.expiresAt }));
    await assertFails(d.doc(`joinCodes/${s.adminCode}`).update({ surveyId: m.sid }));
    await assertFails(d.doc(`joinCodes/${s.adminCode}`).delete());
    await assertFails(d.doc(`surveys/${m.sid}/private/codes`).set({ adminCode: s.adminCode, surveyorCode: randomCode(), expiresAt: m.expiresAt }));
  });
  it('cannot squat extra joinCodes beyond the two in private/codes', async () => {
    const m = await createSurvey('mallory');
    await assertFails(db('mallory').doc('joinCodes/qqqqqq').set({ surveyId: m.sid, role: 'surveyor', expiresAt: m.expiresAt }));
  });
  it('codes must be 6 lowercase letters/digits and differ', async () => {
    await assertFails(createBatch(db('alice'), 'alice', { adminCode: 'ABCDEF' }).b.commit());
    await assertFails(createBatch(db('alice'), 'alice', { adminCode: 'abc12' }).b.commit());
  });
});

// ---------------------------------------------------------------- Reads
describe('reads by strangers', () => {
  it('cannot read the survey, its children, codes or joins, and cannot list', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await env.withSecurityRulesDisabled(async (c) => {
      const f = c.firestore();
      await f.doc(`surveys/${s.sid}/locations/l1`).set({ n: 1, expiresAt: s.expiresAt });
      await f.doc(`surveys/${s.sid}/observations/o1`).set({ n: 1, expiresAt: s.expiresAt });
      await f.doc(`surveys/${s.sid}/surveyors/v1`).set({ n: 1, expiresAt: s.expiresAt });
    });
    const d = db('eve');
    for (const p of ['', '/locations/l1', '/observations/o1', '/surveyors/v1', '/private/codes', '/joins/bob']) {
      await assertFails(d.doc(`surveys/${s.sid}${p}`).get());
    }
    await assertFails(d.collection('surveys').get());
    await assertFails(d.collection('joinCodes').get());
    await assertFails(d.collection('joinCodes').where('surveyId', '==', s.sid).get());
    await assertFails(d.collection(`surveys/${s.sid}/observations`).get());
    await assertFails(d.collectionGroup('observations').get());
    await assertFails(d.collectionGroup('locations').get());
    await assertFails(d.collectionGroup('surveyors').get());
    await assertFails(d.collection('surveys').where('memberUids', 'array-contains', 'alice').get());
    await assertFails(d.collection('surveys').where('adminCode', '==', s.adminCode).get());
  });
  it('a code can be looked up by exact value when signed in, not anonymously', async () => {
    const s = await createSurvey('alice');
    await assertSucceeds(db('eve').doc(`joinCodes/${s.surveyorCode}`).get());
    await assertFails(db(null).doc(`joinCodes/${s.adminCode}`).get());
  });
  it('members can list their own surveys and the survey children', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await assertSucceeds(db('bob').collection('surveys').where('memberUids', 'array-contains', 'bob').get());
    await assertSucceeds(db('bob').collection(`surveys/${s.sid}/observations`).get());
    await assertSucceeds(db('bob').collection(`surveys/${s.sid}/locations`).get());
    await assertSucceeds(db('bob').collection(`surveys/${s.sid}/surveyors`).get());
  });
});

// ---------------------------------------------------------------- Join
describe('flow 2: join with a code', () => {
  it('surveyor code joins as a member, who cannot read the codes', async () => {
    const s = await createSurvey('alice');
    await assertFails(db('bob').doc(`surveys/${s.sid}`).get());
    await join('bob', s);
    await assertSucceeds(db('bob').doc(`surveys/${s.sid}`).get());
    await assertFails(db('bob').doc(`surveys/${s.sid}/private/codes`).get());
  });
  it('admin code joins as an admin', async () => {
    const s = await createSurvey('alice');
    await join('dave', s, 'admin');
    await assertSucceeds(db('dave').doc(`surveys/${s.sid}/private/codes`).get());
  });
  it('joining twice is harmless', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await join('bob', s);
  });
  it('cannot join with no code', async () => {
    const s = await createSurvey('alice');
    await assertFails(db('eve').doc(`surveys/${s.sid}`).update({ memberUids: FieldValue.arrayUnion('eve') }));
  });
  it('cannot join with a wrong code', async () => {
    const s = await createSurvey('alice');
    await assertFails(joinBatch(db('eve'), 'eve', s.sid, 'wrong1', { expiresAt: s.expiresAt }).commit());
  });
  it("cannot join with another survey's code", async () => {
    const s = await createSurvey('alice');
    const other = await createSurvey('eve');
    await assertFails(joinBatch(db('eve2'), 'eve2', s.sid, other.surveyorCode, { expiresAt: s.expiresAt }).commit());
    await assertFails(joinBatch(db('eve'), 'eve', s.sid, other.adminCode, { asAdmin: true, expiresAt: s.expiresAt }).commit());
  });
  it('cannot add another uid, alone or alongside its own', async () => {
    const s = await createSurvey('alice');
    await assertFails(joinBatch(db('eve'), 'eve', s.sid, s.surveyorCode, { expiresAt: s.expiresAt, memberUnion: ['friend'] }).commit());
    await assertFails(joinBatch(db('eve'), 'eve', s.sid, s.surveyorCode, { expiresAt: s.expiresAt, memberUnion: ['eve', 'friend'] }).commit());
  });
  it('cannot write a joins doc for someone else', async () => {
    const s = await createSurvey('alice');
    const d = db('eve');
    const b = d.batch();
    b.set(d.doc(`surveys/${s.sid}/joins/victim`), { code: s.surveyorCode, expiresAt: s.expiresAt });
    b.update(d.doc(`surveys/${s.sid}`), { memberUids: FieldValue.arrayUnion('victim') });
    await assertFails(b.commit());
  });
  it('a surveyor code cannot make the caller an admin', async () => {
    const s = await createSurvey('alice');
    await assertFails(joinBatch(db('eve'), 'eve', s.sid, s.surveyorCode, { asAdmin: true, expiresAt: s.expiresAt }).commit());
  });
  it('cannot change other fields while joining', async () => {
    const s = await createSurvey('alice');
    for (const extra of [{ name: 'pwned' }, { expiresAt: ts(180 * DAY) }, { startWeather: 'x' }]) {
      await assertFails(joinBatch(db('eve'), 'eve', s.sid, s.surveyorCode, { expiresAt: s.expiresAt, extra }).commit());
    }
  });
  it('the joins doc cannot outlive the survey and only its owner can read it', async () => {
    const s = await createSurvey('alice');
    await assertFails(joinBatch(db('eve'), 'eve', s.sid, s.surveyorCode, { expiresAt: ts(180 * DAY) }).commit());
    await join('bob', s);
    await assertFails(db('alice').doc(`surveys/${s.sid}/joins/bob`).get());
    await assertSucceeds(db('bob').doc(`surveys/${s.sid}/joins/bob`).get());
  });
  it('a member cannot write a joins doc that lets someone else in without the code', async () => {
    const s = await createSurvey('alice');
    await join('eve', s);
    await assertFails(db('eve').doc(`surveys/${s.sid}/joins/victim`).set({ code: s.surveyorCode, expiresAt: s.expiresAt }));
  });
  it('a joins doc on its own (no membership change) is rejected', async () => {
    const s = await createSurvey('alice');
    await assertFails(db('eve').doc(`surveys/${s.sid}/joins/eve`).set({ code: s.surveyorCode, expiresAt: s.expiresAt }));
  });
  it('membership is capped at 100', async () => {
    const s = await createSurvey('alice');
    await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(`surveys/${s.sid}`).update({
      memberUids: ['alice', ...Array.from({ length: 99 }, (_, i) => `u${i}`)],
    }));
    await assertFails(joinBatch(db('eve'), 'eve', s.sid, s.surveyorCode, { expiresAt: s.expiresAt }).commit());
  });
  it('a join queued offline needs no reads and is judged at sync', async () => {
    const s = await createSurvey('alice');
    const b = joinBatch(db('bob'), 'bob', s.sid, s.surveyorCode, { expiresAt: s.expiresAt });
    await assertSucceeds(b.commit());
  });
  it('a queued join is rejected if the codes changed meanwhile', async () => {
    const s = await createSurvey('alice');
    const b = joinBatch(db('bob'), 'bob', s.sid, s.surveyorCode, { expiresAt: s.expiresAt });
    await assertSucceeds(swapBatch(db('alice'), s).b.commit());
    await assertFails(b.commit());
  });
});

// ---------------------------------------------------------------- Visits
describe('visits to one site (surveys sharing a projectId)', () => {
  it('a visit may be created with the earlier visit\'s deletion date, unless it has passed', async () => {
    await createSurvey('alice', { expiresAt: ts(2 * DAY), extra: { projectId: 'p1' } });
    await assertFails(createBatch(db('alice'), 'alice', { expiresAt: ts(-1 * DAY), extra: { projectId: 'p1' } }).b.commit());
  });
  it('membership of one visit gives no access to another', async () => {
    const first = await createSurvey('alice', { extra: { projectId: 'p1' } });
    const second = await createSurvey('alice', { extra: { projectId: 'p1' } });
    await join('bob', first);
    await join('carol', first, 'admin');
    for (const uid of ['bob', 'carol']) {
      const d = db(uid);
      await assertSucceeds(d.doc(`surveys/${first.sid}`).get());
      await assertFails(d.doc(`surveys/${second.sid}`).get());
      await assertFails(d.doc(`surveys/${second.sid}/private/codes`).get());
      await assertFails(d.collection('surveys').where('projectId', '==', 'p1').get());
    }
  });
  it('claiming a projectId gives no access to the surveys that share it', async () => {
    const s = await createSurvey('alice', { extra: { projectId: 'p1' } });
    await createSurvey('mallory', { extra: { projectId: 'p1' } });
    await assertFails(db('mallory').doc(`surveys/${s.sid}`).get());
  });
});

// ---------------------------------------------------------------- Edit
describe('flow 3: edits', () => {
  it('a surveyor may record weather and complete the survey, nothing else', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    const r = db('bob').doc(`surveys/${s.sid}`);
    await assertSucceeds(r.update({ startWeather: { rain: 'dry' }, updatedAt: Timestamp.now() }));
    await assertSucceeds(r.update({ endWeather: { rain: 'dry' }, updatedAt: Timestamp.now() }));
    await assertFails(r.update({ status: 'active' }));
    await assertFails(r.update({ name: 'x' }));
    await assertFails(r.update({ sitePin: { latitude: 51.4545, longitude: -2.5879 }, updatedAt: Timestamp.now() }));
    await assertFails(r.update({ projectId: 'p2', updatedAt: Timestamp.now() }));
    await assertFails(r.update({ adminUids: FieldValue.arrayUnion('bob') }));
    await assertFails(r.update({ memberUids: FieldValue.arrayUnion('friend') }));
    await assertFails(r.update({ memberUids: FieldValue.arrayRemove('alice') }));
    await assertFails(r.update({ expiresAt: ts(180 * DAY) }));
    await assertFails(r.update({ expiresAt: ts(1 * DAY) }));
    await assertFails(r.delete());
    await assertSucceeds(r.update({ status: 'completed', updatedAt: Timestamp.now() }));
  });
  it('a surveyor cannot read or replace the codes', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await assertFails(db('bob').doc(`surveys/${s.sid}/private/codes`).get());
    await assertFails(db('bob').doc(`surveys/${s.sid}/private/codes`).set({ adminCode: 'bbbbbb', surveyorCode: 'cccccc', expiresAt: s.expiresAt }));
    await assertFails(swapBatch(db('bob'), s).b.commit());
  });
  it('an admin edits fields and may lower, not raise, expiresAt', async () => {
    const s = await createSurvey('alice');
    const r = db('alice').doc(`surveys/${s.sid}`);
    await assertSucceeds(r.update({ name: 'renamed', postcode: 'ZZ1 1ZZ', status: 'active' }));
    await assertSucceeds(r.update({ sitePin: { latitude: 51.4545, longitude: -2.5879 } }));
    await assertSucceeds(r.update({ projectId: 'p1' }));
    await assertSucceeds(r.update({ status: 'completed', expiresAt: ts(30 * DAY) }));
    await assertFails(r.update({ expiresAt: ts(60 * DAY) }));
    await assertFails(r.update({ memberUids: FieldValue.arrayUnion('friend') }));
    await assertFails(r.update({ createdBy: 'x' }));
    await assertFails(r.update({ sidNonce: 'x'.repeat(20) }));
    await assertSucceeds(r.update({ adminCode: FieldValue.delete(), surveyorCode: FieldValue.delete() }));
  });
  it('children carry expiresAt no later than the survey and never raised', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    const b = db('bob');
    await assertSucceeds(b.doc(`surveys/${s.sid}/observations/o1`).set({ n: 1, expiresAt: s.expiresAt }));
    await assertFails(b.doc(`surveys/${s.sid}/observations/o2`).set({ n: 1, expiresAt: ts(180.9 * DAY) }));
    await assertFails(b.doc(`surveys/${s.sid}/observations/o3`).set({ n: 1 }));
    await assertFails(b.doc(`surveys/${s.sid}/observations/o1`).update({ expiresAt: ts(180.9 * DAY) }));
    await assertSucceeds(b.doc(`surveys/${s.sid}/observations/o1`).update({ n: 2 }));
    await assertSucceeds(b.doc(`surveys/${s.sid}/observations/o4`).set({ n: 1, expiresAt: ts(50 * DAY) }));
    await assertFails(b.doc(`surveys/${s.sid}/observations/o4`).update({ expiresAt: ts(90 * DAY) }));
    await assertFails(db('eve').doc(`surveys/${s.sid}/observations/o9`).set({ n: 1, expiresAt: s.expiresAt }));
    await assertFails(b.doc(`surveys/${s.sid}/other/x`).set({ n: 1, expiresAt: s.expiresAt }));
  });
  it('members create and update locations and surveyors; only admins delete them', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    const b = db('bob');
    await assertSucceeds(b.doc(`surveys/${s.sid}/locations/l1`).set({ n: 1, expiresAt: s.expiresAt }));
    await assertSucceeds(b.doc(`surveys/${s.sid}/locations/l1`).update({ n: 2 }));
    await assertSucceeds(b.doc(`surveys/${s.sid}/surveyors/v1`).set({ name: 'Bob', expiresAt: s.expiresAt }));
    await assertFails(b.doc(`surveys/${s.sid}/locations/l1`).delete());
    await assertFails(b.doc(`surveys/${s.sid}/surveyors/v1`).delete());
    await assertSucceeds(b.doc(`surveys/${s.sid}/observations/o1`).set({ n: 1, expiresAt: s.expiresAt }));
    await assertSucceeds(b.doc(`surveys/${s.sid}/observations/o1`).delete());
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}/locations/l1`).delete());
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}/surveyors/v1`).delete());
  });
});

// ---------------------------------------------------------------- Remove
describe('flow 4: remove devices and issue new codes', () => {
  it('admin removes a member and replaces both codes in one batch', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    const { b, newSurveyor } = swapBatch(db('alice'), s, { removeUids: ['bob'] });
    await assertSucceeds(b.commit());
    await assertFails(db('bob').doc(`surveys/${s.sid}`).get());
    await assertFails(joinBatch(db('bob'), 'bob', s.sid, s.surveyorCode, { expiresAt: s.expiresAt }).commit());
    await assertSucceeds(joinBatch(db('carol'), 'carol', s.sid, newSurveyor, { expiresAt: s.expiresAt }).commit());
  });
  it('a removed member cannot rejoin by reusing a leftover joins doc', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await assertSucceeds(swapBatch(db('alice'), s, { removeUids: ['bob'] }).b.commit());
    await assertFails(db('bob').doc(`surveys/${s.sid}`).update({ memberUids: FieldValue.arrayUnion('bob') }));
  });
  it('the leftover joins docs can be deleted afterwards by the admin', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await assertSucceeds(swapBatch(db('alice'), s, { removeUids: ['bob'] }).b.commit());
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}/joins/bob`).delete());
  });
  it('removing several members at once works within the rules limits', async () => {
    const s = await createSurvey('alice');
    for (const u of ['bob', 'carol', 'dan', 'erin', 'finn']) await join(u, s);
    await join('gina', s, 'admin');
    const { b } = swapBatch(db('alice'), s, { removeUids: ['bob', 'carol', 'dan', 'erin', 'finn', 'gina'] });
    await assertSucceeds(b.commit());
  });
  it('"sign out other devices": remove everyone but me in one batch', async () => {
    const s = await createSurvey('alice');
    for (const u of Array.from({ length: 20 }, (_, i) => `u${i}`)) await join(u, s);
    const all = Array.from({ length: 20 }, (_, i) => `u${i}`);
    await assertSucceeds(swapBatch(db('alice'), s, { removeUids: all }).b.commit());
  });
  it('removal without new codes is rejected', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await assertFails(db('alice').doc(`surveys/${s.sid}`).update({ memberUids: FieldValue.arrayRemove('bob') }));
  });
  it('an admin cannot add someone, even while issuing new codes', async () => {
    const s = await createSurvey('alice');
    const d = db('alice');
    const { b } = swapBatch(d, s);
    b.update(d.doc(`surveys/${s.sid}`), { memberUids: FieldValue.arrayUnion('friend') });
    await assertFails(b.commit());
  });
  it('new codes must delete the old joinCodes', async () => {
    const s = await createSurvey('alice');
    await assertFails(swapBatch(db('alice'), s, { deleteOld: false }).b.commit());
    const d = db('alice');
    const keepOldAdmin = swapBatch(d, s, { deleteOld: false });
    keepOldAdmin.b.delete(d.doc(`joinCodes/${s.surveyorCode}`));
    await assertFails(keepOldAdmin.b.commit());
    await assertSucceeds(swapBatch(db('alice'), s).b.commit());
  });
  it('a surveyor cannot remove others or issue codes', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await join('carol', s);
    await assertFails(swapBatch(db('bob'), s, { removeUids: ['carol'] }).b.commit());
    await assertFails(swapBatch(db('bob'), s).b.commit());
    await assertFails(db('bob').doc(`surveys/${s.sid}/joins/carol`).delete());
  });
  it('the last admin cannot be removed', async () => {
    const s = await createSurvey('alice');
    await assertFails(swapBatch(db('alice'), s, { removeUids: ['alice'] }).b.commit());
  });
  it('a member can leave by deleting their own joins doc (they stay a member until removed)', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    await assertSucceeds(db('bob').doc(`surveys/${s.sid}/joins/bob`).delete());
  });
});

// ---------------------------------------------------------------- Delete
describe('flow 5: delete a survey', () => {
  it('admin deletes children then the survey; a surveyor cannot', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    const d = db('alice');
    await assertSucceeds(d.doc(`surveys/${s.sid}/observations/o1`).set({ n: 1, expiresAt: s.expiresAt }));
    await assertFails(db('bob').doc(`surveys/${s.sid}`).delete());
    const b = d.batch();
    b.delete(d.doc(`surveys/${s.sid}/observations/o1`));
    b.delete(d.doc(`surveys/${s.sid}/joins/bob`));
    b.delete(d.doc(`joinCodes/${s.adminCode}`));
    b.delete(d.doc(`joinCodes/${s.surveyorCode}`));
    b.delete(d.doc(`surveys/${s.sid}/private/codes`));
    b.delete(d.doc(`surveys/${s.sid}`));
    await assertSucceeds(b.commit());
  });
  it('after the survey doc is gone, anyone signed in can clean up leftovers but not read them', async () => {
    const s = await createSurvey('alice');
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}/observations/o1`).set({ n: 1, expiresAt: s.expiresAt }));
    await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(`surveys/${s.sid}`).delete());
    await assertFails(db('alice').doc(`surveys/${s.sid}/observations/o1`).get());
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}/observations/o1`).delete());
    await assertSucceeds(db('alice').doc(`joinCodes/${s.adminCode}`).delete());
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}/private/codes`).delete());
  });
});

// ---------------------------------------------------------------- Legacy
describe('surveys created before the membership model (after the backfill)', () => {
  it('the first device to join with the admin code becomes admin; surveyors join as members', async () => {
    const s = await seedLegacySurvey();
    await assertFails(db('alice').doc(`surveys/${s.sid}`).get());
    await assertSucceeds(joinBatch(db('alice'), 'alice', s.sid, s.adminCode, { asAdmin: true, expiresAt: s.expiresAt }).commit());
    await assertSucceeds(joinBatch(db('bob'), 'bob', s.sid, s.surveyorCode, { expiresAt: s.expiresAt }).commit());
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}/private/codes`).get());
    await assertSucceeds(db('bob').doc(`surveys/${s.sid}/observations/o1`).get());
    await assertSucceeds(db('alice').doc(`surveys/${s.sid}`).update({ name: 'renamed' }));
  });
  it('cannot be taken over with the wrong code or by rebinding the id', async () => {
    const s = await seedLegacySurvey();
    await assertFails(joinBatch(db('eve'), 'eve', s.sid, 'zzzzzz', { asAdmin: true, expiresAt: s.expiresAt }).commit());
    await assertSucceeds(joinBatch(db('alice'), 'alice', s.sid, s.adminCode, { asAdmin: true, expiresAt: s.expiresAt }).commit());
    await assertFails(db('alice').doc(`surveys/${s.sid}`).update({ createdBy: 'alice' }));
  });
  it('legacy codes are no longer findable by query', async () => {
    const s = await seedLegacySurvey();
    await assertFails(db('eve').collection('surveys').where('adminCode', '==', s.adminCode).get());
    await assertFails(db('eve').collection('surveys').where('surveyorCode', '==', s.surveyorCode).get());
  });
});

// ---------------------------------------------------------------- Storage
describe('storage (cross-service firestore.get)', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  it('members upload, read and replace; strangers cannot; types and size are checked', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    const p = `surveys/${s.sid}/locations/l1/frontView/a.jpg`;
    await assertSucceeds(st('bob').ref(p).put(bytes, { contentType: 'image/jpeg' }));
    await assertSucceeds(st('bob').ref(p).getMetadata());
    await assertSucceeds(st('alice').ref(`surveys/${s.sid}/boundary/plan.pdf`).put(bytes, { contentType: 'application/pdf' }));
    await assertFails(st('eve').ref(p).getMetadata());
    await assertFails(st('eve').ref(`surveys/${s.sid}/locations/l1/frontView/b.jpg`).put(bytes, { contentType: 'image/jpeg' }));
    await assertFails(st(null).ref(p).getMetadata());
    await assertFails(st('bob').ref(`surveys/${s.sid}/x/c.exe`).put(bytes, { contentType: 'application/x-msdownload' }));
    await assertFails(st('eve').ref(p).delete());
    await assertSucceeds(st('bob').ref(p).delete());
  });
  it('legacy paths outside surveys/ are closed', async () => {
    await assertFails(st('eve').ref('locations/l1/frontView/x.jpg').put(bytes, { contentType: 'image/jpeg' }));
    await assertFails(st('eve').ref('locations/l1/frontView/x.jpg').getMetadata());
  });
  it('a removed member loses storage access', async () => {
    const s = await createSurvey('alice');
    await join('bob', s);
    const p = `surveys/${s.sid}/locations/l1/frontView/a.jpg`;
    await assertSucceeds(st('alice').ref(p).put(bytes, { contentType: 'image/jpeg' }));
    await assertSucceeds(swapBatch(db('alice'), s, { removeUids: ['bob'] }).b.commit());
    await assertFails(st('bob').ref(p).getMetadata());
  });
});

describe('app settings (config)', () => {
  it('lets a signed-in device read a settings document, and nobody list or write them', async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc('config/flags').set({ legacyCodes: true }));
    await assertSucceeds(db('alice').doc('config/flags').get());
    await assertFails(db(null).doc('config/flags').get());
    await assertFails(db('alice').collection('config').get());
    await assertFails(db('alice').doc('config/flags').set({ legacyCodes: false }));
    await assertFails(db('alice').doc('config/other').set({ x: 1 }));
    await assertFails(db('alice').doc('config/flags').delete());
  });
});
