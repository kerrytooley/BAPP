// The migrations against the Firestore and Storage emulators (pnpm test).
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  GRACE_DAYS,
  RETENTION_DAYS,
  backfillExpiresAt,
  backfillMembership,
  migrateMediaPaths,
  reconcileMembership,
  setLegacyFlag,
  stripLegacyCodes,
} from '../src/migrations.mjs';

const DAY = 86_400_000;
const PROJECT = 'demo-bapp-admin';
let app;
let db;
let bucket;

beforeAll(() => {
  app = initializeApp({ projectId: PROJECT, storageBucket: `${PROJECT}.appspot.com` }, 'migrations-test');
  db = getFirestore(app);
  bucket = getStorage(app).bucket();
});
afterAll(async () => { await deleteApp(app); });
beforeEach(async () => {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await bucket.deleteFiles({ force: true }).catch(() => undefined);
});

const ts = (ms) => Timestamp.fromMillis(ms);
const get = async (path) => (await db.doc(path).get()).data();

/** A survey the way 1.0 wrote it. */
async function seed10(id, { createdAt = Date.now() - 10 * DAY, codes = { adminCode: `a${id}`.padEnd(6, '0').slice(0, 6), surveyorCode: `s${id}`.padEnd(6, '0').slice(0, 6) } } = {}) {
  await db.doc(`surveys/${id}`).set({ ...codes, name: id, status: 'active', data: {}, createdAt: ts(createdAt), updatedAt: ts(createdAt) });
  await db.doc(`surveys/${id}/locations/l-${id}`).set({ id: `l-${id}`, surveyId: id, name: 'L', createdAt: ts(createdAt) });
  await db.doc(`surveys/${id}/surveyors/v-${id}`).set({ id: `v-${id}`, surveyId: id, name: 'V' });
  await db.doc(`surveys/${id}/observations/o-${id}`).set({ id: `o-${id}`, surveyId: id, locationId: `l-${id}` });
  return codes;
}

describe('expires-at', () => {
  it('changes nothing on a dry run, but reports what it would do', async () => {
    await seed10('s1');
    const report = await backfillExpiresAt({ db });
    expect(report).toMatchObject({ surveys: 1, set: 1, children: 3 });
    expect((await get('surveys/s1')).expiresAt).toBeUndefined();
  });

  it('sets 119 days from creation on the survey and its children', async () => {
    const created = Date.now() - 10 * DAY;
    await seed10('s1', { createdAt: created });
    await backfillExpiresAt({ db, apply: true });
    const expiry = (await get('surveys/s1')).expiresAt.toMillis();
    expect(expiry).toBe(created + RETENTION_DAYS * DAY);
    for (const path of ['surveys/s1/locations/l-s1', 'surveys/s1/surveyors/v-s1', 'surveys/s1/observations/o-s1']) {
      expect((await get(path)).expiresAt.toMillis()).toBe(expiry);
    }
  });

  it('gives surveys already past retention a grace period rather than deleting them at once', async () => {
    const now = Date.now();
    await seed10('old', { createdAt: now - 200 * DAY });
    const report = await backfillExpiresAt({ db, apply: true, now });
    expect(report.grace).toBe(1);
    expect((await get('surveys/old')).expiresAt.toMillis()).toBe(now + GRACE_DAYS * DAY);
  });

  it('is idempotent, and brings forward children that would outlive their survey', async () => {
    await seed10('s1');
    await backfillExpiresAt({ db, apply: true });
    await db.doc('surveys/s1/locations/late').set({ expiresAt: ts(Date.now() + 500 * DAY) });
    const again = await backfillExpiresAt({ db, apply: true });
    expect(again).toMatchObject({ set: 0, children: 1 });
    expect((await get('surveys/s1/locations/late')).expiresAt).toEqual((await get('surveys/s1')).expiresAt);
    expect(await backfillExpiresAt({ db, apply: true })).toMatchObject({ set: 0, children: 0, writes: 0 });
  });
});

describe('membership', () => {
  it('needs expires-at first', async () => {
    await seed10('s1');
    expect(await backfillMembership({ db, apply: true })).toMatchObject({ missingExpiry: 1, writes: 0 });
  });

  it('adds empty membership, admin-only codes and the joinCodes lookups', async () => {
    const codes = await seed10('s1');
    await backfillExpiresAt({ db, apply: true });
    const report = await backfillMembership({ db, apply: true });
    expect(report).toMatchObject({ updated: 1, codesCreated: 1, joinCodesCreated: 2, conflicts: 0 });
    const survey = await get('surveys/s1');
    expect(survey).toMatchObject({ memberUids: [], adminUids: [], createdBy: null, sidNonce: null });
    expect(await get('surveys/s1/private/codes')).toEqual({ ...codes, expiresAt: survey.expiresAt });
    expect(await get(`joinCodes/${codes.adminCode}`)).toEqual({ surveyId: 's1', role: 'admin', expiresAt: survey.expiresAt });
    expect(await get(`joinCodes/${codes.surveyorCode}`)).toEqual({ surveyId: 's1', role: 'surveyor', expiresAt: survey.expiresAt });
    expect(survey.adminCode).toBe(codes.adminCode); // still there for 1.0 until the switch-over
  });

  it('keeps members a 1.1 device added before the backfill (it adopted the survey)', async () => {
    await seed10('s1');
    await db.doc('surveys/s1').update({ memberUids: ['early'], adminUids: ['early'] });
    await backfillExpiresAt({ db, apply: true });
    await backfillMembership({ db, apply: true });
    expect(await get('surveys/s1')).toMatchObject({ memberUids: ['early'], adminUids: ['early'] });
  });

  it('reports, and leaves alone, a code that another survey already has', async () => {
    await seed10('s1', { codes: { adminCode: 'dup111', surveyorCode: 'aaa111' } });
    await seed10('s2', { codes: { adminCode: 'bbb222', surveyorCode: 'dup111' } });
    await backfillExpiresAt({ db, apply: true });
    const report = await backfillMembership({ db, apply: true });
    expect(report.conflicts).toBe(1);
    const owner = (await get('joinCodes/dup111')).surveyId;
    expect(['s1', 's2']).toContain(owner);
  });

  it('skips surveys without usable codes', async () => {
    await db.doc('surveys/broken').set({ name: 'x', createdAt: ts(Date.now()) });
    await backfillExpiresAt({ db, apply: true });
    expect(await backfillMembership({ db, apply: true })).toMatchObject({ missingCodes: 1, codesCreated: 0 });
  });

  it('is idempotent', async () => {
    await seed10('s1');
    await backfillExpiresAt({ db, apply: true });
    await backfillMembership({ db, apply: true });
    expect(await backfillMembership({ db, apply: true })).toMatchObject({ updated: 0, codesCreated: 0, joinCodesCreated: 0, writes: 0 });
  });

  it('never puts a code in its report', async () => {
    const codes = await seed10('s1');
    await backfillExpiresAt({ db, apply: true });
    const text = JSON.stringify(await backfillMembership({ db, apply: true }));
    expect(text).not.toContain(codes.adminCode);
    expect(text).not.toContain(codes.surveyorCode);
  });
});

describe('media-paths', () => {
  it("moves a location's media under its survey and repoints the references", async () => {
    await seed10('s1');
    await bucket.file('locations/l-s1/frontView/x/source.heic').save('heic');
    await bucket.file('locations/l-s1/frontView/x/render.jpg').save('jpg');
    await bucket.file('locations/other/frontView/y/source.jpg').save('other');
    await db.doc('surveys/s1/locations/l-s1').update({
      frontViewImage: { sourceRef: 'locations/l-s1/frontView/x/source.heic', renderRef: 'locations/l-s1/frontView/x/render.jpg', status: 'ready' },
      equipmentImage: { sourceRef: 'surveys/s1/locations/l-s1/equipment/z/source.jpg', renderRef: null, status: 'processing' },
    });

    expect(await migrateMediaPaths({ db, bucket })).toMatchObject({ objectsMoved: 2, refsUpdated: 1 });
    expect((await bucket.file('locations/l-s1/frontView/x/source.heic').exists())[0]).toBe(true);

    const report = await migrateMediaPaths({ db, bucket, apply: true });
    expect(report).toMatchObject({ objectsMoved: 2, refsUpdated: 1, missingObjects: 0 });
    const location = await get('surveys/s1/locations/l-s1');
    expect(location.frontViewImage).toEqual({
      sourceRef: 'surveys/s1/locations/l-s1/frontView/x/source.heic',
      renderRef: 'surveys/s1/locations/l-s1/frontView/x/render.jpg',
      status: 'ready',
    });
    expect(location.equipmentImage.sourceRef).toBe('surveys/s1/locations/l-s1/equipment/z/source.jpg');
    const [moved] = await bucket.file('surveys/s1/locations/l-s1/frontView/x/source.heic').download();
    expect(moved.toString()).toBe('heic');
    expect((await bucket.file('locations/l-s1/frontView/x/source.heic').exists())[0]).toBe(false);
    expect((await bucket.file('locations/other/frontView/y/source.jpg').exists())[0]).toBe(true);

    expect(await migrateMediaPaths({ db, bucket, apply: true })).toMatchObject({ objectsMoved: 0, refsUpdated: 0, writes: 0 });
  });

  it('reports references to media that no longer exists', async () => {
    await seed10('s1');
    await db.doc('surveys/s1/locations/l-s1').update({ frontViewImage: { sourceRef: 'locations/l-s1/gone.jpg', renderRef: null, status: 'ready' } });
    expect(await migrateMediaPaths({ db, bucket, apply: true })).toMatchObject({ missingObjects: 1, refsUpdated: 1 });
  });
});

async function migrated(id, members) {
  const codes = await seed10(id);
  await backfillExpiresAt({ db, apply: true });
  await backfillMembership({ db, apply: true });
  if (Object.keys(members).length) await db.doc(`surveys/${id}`).update(members);
  return codes;
}

describe('reconcile', () => {
  it('keeps the creator and members with a proof for a current code; removes members without one', async () => {
    const codes = await migrated('s1', { memberUids: ['creator', 'admin', 'surveyor', 'planted'], adminUids: ['creator', 'admin'], createdBy: 'creator' });
    await db.doc('surveys/s1/joins/admin').set({ code: codes.adminCode });
    await db.doc('surveys/s1/joins/surveyor').set({ code: codes.surveyorCode });

    expect(await reconcileMembership({ db })).toMatchObject({ membersRemoved: 1, writes: 1 });
    expect((await get('surveys/s1')).memberUids).toHaveLength(4);

    await reconcileMembership({ db, apply: true });
    expect(await get('surveys/s1')).toMatchObject({ memberUids: ['creator', 'admin', 'surveyor'], adminUids: ['creator', 'admin'] });
  });

  it('takes admin away from a member whose proof is only the surveyor code', async () => {
    const codes = await migrated('s1', { memberUids: ['real', 'climber'], adminUids: ['real', 'climber'] });
    await db.doc('surveys/s1/joins/real').set({ code: codes.adminCode });
    await db.doc('surveys/s1/joins/climber').set({ code: codes.surveyorCode });
    expect(await reconcileMembership({ db, apply: true })).toMatchObject({ adminsRemoved: 1, membersRemoved: 0 });
    expect(await get('surveys/s1')).toMatchObject({ memberUids: ['real', 'climber'], adminUids: ['real'] });
  });

  it('keeps, and reports, members whose proof is for codes since replaced', async () => {
    await migrated('s1', { memberUids: ['a', 'b'], adminUids: ['a'] });
    await db.doc('surveys/s1/joins/a').set({ code: 'old111' });
    await db.doc('surveys/s1/joins/b').set({ code: 'old222' });
    expect(await reconcileMembership({ db, apply: true })).toMatchObject({ staleProofs: 2, membersRemoved: 0, adminsRemoved: 0 });
  });

  it('never leaves a survey without an admin', async () => {
    const codes = await migrated('s1', { memberUids: ['only'], adminUids: ['only'] });
    await db.doc('surveys/s1/joins/only').set({ code: codes.surveyorCode });
    await reconcileMembership({ db, apply: true });
    expect((await get('surveys/s1')).adminUids).toEqual(['only']);
  });

  it("deletes joinCodes that don't match their survey's codes", async () => {
    const codes = await migrated('s1', {});
    await db.doc('joinCodes/zzz999').set({ surveyId: 's1', role: 'admin' });
    await db.doc('joinCodes/yyy888').set({ surveyId: 'nowhere', role: 'surveyor' });
    expect(await reconcileMembership({ db, apply: true })).toMatchObject({ strayJoinCodes: 2 });
    expect(await get('joinCodes/zzz999')).toBeUndefined();
    expect(await get(`joinCodes/${codes.adminCode}`)).toBeDefined();
  });
});

describe('strip-legacy-codes and legacy-flag', () => {
  it('removes the codes from migrated survey documents only', async () => {
    await migrated('s1', {});
    await db.doc('surveys/unmigrated').set({ adminCode: 'qqq111', surveyorCode: 'qqq222' });
    expect(await stripLegacyCodes({ db, apply: true })).toMatchObject({ stripped: 1, keptNoPrivateCodes: 1 });
    const survey = await get('surveys/s1');
    expect(survey.adminCode).toBeUndefined();
    expect(survey.surveyorCode).toBeUndefined();
    expect(await get('surveys/s1/private/codes')).toBeDefined();
    expect((await get('surveys/unmigrated')).adminCode).toBe('qqq111');
  });

  it('turns the legacy flag off', async () => {
    await expect(setLegacyFlag({ db, apply: true })).rejects.toThrow(/value/);
    await setLegacyFlag({ db, apply: true, value: false });
    expect(await get('config/flags')).toEqual({ legacyCodes: false });
  });
});
