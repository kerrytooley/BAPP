// Release A migrations (FIREBASE_ARCHITECTURE.md; tracker §2.9). Each one is
// idempotent, reports what it found and changes nothing unless `apply` is set.
// Codes are credentials: reports count them, never print them.
//
// Order (see README.md):
//   adoption window:  expires-at -> membership         (1.0 and 1.1 both in use)
//   switch-over:      media-paths -> reconcile -> strip-legacy-codes -> legacy-flag off
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

export const RETENTION_DAYS = 119;
/** Surveys already past retention when expiresAt is first set get this long before deletion. */
export const GRACE_DAYS = 30;
const DAY = 86_400_000;
const CHILDREN = ['locations', 'surveyors', 'observations'];
const CODE = /^[a-z0-9]{6}$/;
const BATCH_LIMIT = 400;

/** Collects writes and commits them in batches, or only counts them on a dry run. */
class Writer {
  constructor(db, apply) {
    this.db = db;
    this.apply = apply;
    this.batch = null;
    this.pending = 0;
    this.writes = 0;
  }
  async op(fn) {
    this.writes++;
    if (!this.apply) return;
    this.batch ??= this.db.batch();
    fn(this.batch);
    if (++this.pending >= BATCH_LIMIT) await this.flush();
  }
  set(ref, data, options) { return this.op((b) => (options ? b.set(ref, data, options) : b.set(ref, data))); }
  update(ref, data) { return this.op((b) => b.update(ref, data)); }
  delete(ref) { return this.op((b) => b.delete(ref)); }
  async flush() {
    if (this.batch) await this.batch.commit();
    this.batch = null;
    this.pending = 0;
  }
}

const toMillis = (v) => (v instanceof Timestamp ? v.toMillis() : v instanceof Date ? v.getTime() : null);
const legacyCodes = (d) => ({
  adminCode: typeof d.adminCode === 'string' ? d.adminCode : null,
  surveyorCode: typeof d.surveyorCode === 'string' ? d.surveyorCode : null,
});

/** The deletion date a survey gets: retention from creation, but never sooner than the grace period. */
export function expiryFor(createdAtMs, nowMs) {
  return Math.max(createdAtMs + RETENTION_DAYS * DAY, nowMs + GRACE_DAYS * DAY);
}

/**
 * expires-at: give every survey without one a deletion date, and stamp it on
 * its children (which must not outlive it). Children with a later date are
 * brought forward.
 */
export async function backfillExpiresAt({ db, apply = false, now = Date.now() }) {
  const w = new Writer(db, apply);
  const report = { surveys: 0, set: 0, grace: 0, children: 0 };
  for (const survey of (await db.collection('surveys').get()).docs) {
    report.surveys++;
    const d = survey.data();
    let expiry = toMillis(d.expiresAt);
    if (expiry === null) {
      const created = toMillis(d.createdAt) ?? toMillis(d.updatedAt) ?? now;
      expiry = expiryFor(created, now);
      if (expiry > created + RETENTION_DAYS * DAY) report.grace++;
      report.set++;
      await w.update(survey.ref, { expiresAt: Timestamp.fromMillis(expiry) });
    }
    for (const sub of CHILDREN) {
      for (const child of (await survey.ref.collection(sub).get()).docs) {
        const own = toMillis(child.get('expiresAt'));
        if (own === null || own > expiry) {
          report.children++;
          await w.update(child.ref, { expiresAt: Timestamp.fromMillis(expiry) });
        }
      }
    }
  }
  await w.flush();
  return { ...report, writes: w.writes };
}

/**
 * membership: give 1.0 surveys the membership fields (empty: devices adopt
 * their surveys themselves), an admin-only private/codes and the joinCodes
 * lookups. Needs expires-at first. A code already pointing at another survey
 * is reported and left alone (that survey keeps working through its legacy
 * fields until the switch-over).
 */
export async function backfillMembership({ db, apply = false }) {
  const w = new Writer(db, apply);
  const report = { surveys: 0, updated: 0, codesCreated: 0, joinCodesCreated: 0, missingExpiry: 0, missingCodes: 0, conflicts: 0 };
  // Codes claimed earlier in this run: writes are batched, so reads don't see them yet.
  const claimed = new Map();
  for (const survey of (await db.collection('surveys').get()).docs) {
    report.surveys++;
    const d = survey.data();
    const expiresAt = d.expiresAt instanceof Timestamp ? d.expiresAt : null;
    if (!expiresAt) { report.missingExpiry++; continue; }
    if (!Array.isArray(d.memberUids) || !Array.isArray(d.adminUids) || !('createdBy' in d) || !('sidNonce' in d)) {
      report.updated++;
      await w.update(survey.ref, {
        memberUids: Array.isArray(d.memberUids) ? d.memberUids : [],
        adminUids: Array.isArray(d.adminUids) ? d.adminUids : [],
        createdBy: d.createdBy ?? null,
        sidNonce: d.sidNonce ?? null,
      });
    }
    const codesRef = survey.ref.collection('private').doc('codes');
    const stored = await codesRef.get();
    const codes = stored.exists ? legacyCodes(stored.data()) : legacyCodes(d);
    if (!CODE.test(codes.adminCode ?? '') || !CODE.test(codes.surveyorCode ?? '') || codes.adminCode === codes.surveyorCode) {
      report.missingCodes++;
      continue;
    }
    if (!stored.exists) {
      report.codesCreated++;
      await w.set(codesRef, { ...codes, expiresAt });
    }
    for (const [code, role] of [[codes.adminCode, 'admin'], [codes.surveyorCode, 'surveyor']]) {
      const ref = db.collection('joinCodes').doc(code);
      const existing = await ref.get();
      const owner = claimed.get(code) ?? (existing.exists ? { surveyId: existing.get('surveyId'), role: existing.get('role') } : null);
      if (!owner) {
        report.joinCodesCreated++;
        claimed.set(code, { surveyId: survey.id, role });
        await w.set(ref, { surveyId: survey.id, role, expiresAt });
      } else if (owner.surveyId !== survey.id || owner.role !== role) {
        report.conflicts++;
      }
    }
  }
  await w.flush();
  return { ...report, writes: w.writes };
}

/**
 * media-paths: move location media from 1.0's `locations/{locationId}/...` to
 * `surveys/{surveyId}/locations/{locationId}/...` (only surveys/** is open under
 * the membership rules) and repoint the references. Run once 1.0 is gone (the
 * switch-over), since 1.0 still writes the old paths.
 */
export async function migrateMediaPaths({ db, bucket, apply = false }) {
  const w = new Writer(db, apply);
  const report = { locations: 0, objectsMoved: 0, refsUpdated: 0, missingObjects: 0 };
  for (const survey of (await db.collection('surveys').get()).docs) {
    for (const location of (await survey.ref.collection('locations').get()).docs) {
      report.locations++;
      const from = `locations/${location.id}/`;
      const to = `surveys/${survey.id}/locations/${location.id}/`;
      const [files] = await bucket.getFiles({ prefix: from });
      for (const file of files) {
        report.objectsMoved++;
        if (apply) await file.move(to + file.name.slice(from.length));
      }
      const changes = {};
      for (const field of ['frontViewImage', 'equipmentImage']) {
        const asset = location.get(field);
        if (!asset || typeof asset !== 'object') continue;
        const moved = { ...asset };
        let changed = false;
        for (const key of ['sourceRef', 'renderRef']) {
          if (typeof asset[key] === 'string' && asset[key].startsWith(from)) {
            moved[key] = to + asset[key].slice(from.length);
            changed = true;
            if (!files.some((f) => f.name === asset[key])) report.missingObjects++;
          }
        }
        if (changed) changes[field] = moved;
      }
      if (Object.keys(changes).length) {
        report.refsUpdated++;
        await w.update(location.ref, changes);
      }
    }
  }
  await w.flush();
  return { ...report, writes: w.writes };
}

/**
 * reconcile: at the switch-over, check membership written while anyone could
 * write it (adoption rules). A member must be the creator or hold a joins proof
 * whose code is one of the survey's current codes; admins, the admin code.
 * Members with no proof at all are removed; members whose proof is for an old
 * code (codes were replaced since) are only reported. joinCodes that don't
 * match their survey's private/codes are deleted.
 */
export async function reconcileMembership({ db, apply = false }) {
  const w = new Writer(db, apply);
  const report = { surveys: 0, membersRemoved: 0, adminsRemoved: 0, staleProofs: 0, strayJoinCodes: 0 };
  const current = new Map();
  for (const survey of (await db.collection('surveys').get()).docs) {
    report.surveys++;
    const d = survey.data();
    const codes = legacyCodes((await survey.ref.collection('private').doc('codes').get()).data() ?? {});
    current.set(survey.id, codes);
    const members = Array.isArray(d.memberUids) ? d.memberUids : [];
    const admins = Array.isArray(d.adminUids) ? d.adminUids : [];
    const keepMembers = [];
    const keepAdmins = [];
    for (const uid of members) {
      const proof = uid === d.createdBy ? null : (await survey.ref.collection('joins').doc(uid).get()).data();
      const code = proof?.code;
      const valid = uid === d.createdBy || code === codes.adminCode || code === codes.surveyorCode;
      if (valid || typeof code === 'string') keepMembers.push(uid);
      if (!valid && typeof code === 'string') report.staleProofs++;
      if (admins.includes(uid) && (uid === d.createdBy || code === codes.adminCode || (!valid && typeof code === 'string'))) {
        keepAdmins.push(uid);
      }
    }
    // Never leave a survey without an admin: keep the existing admins then.
    const keptAdmins = keepAdmins.length ? keepAdmins : admins.filter((u) => keepMembers.includes(u));
    if (keepMembers.length !== members.length || keptAdmins.length !== admins.length) {
      report.membersRemoved += members.length - keepMembers.length;
      report.adminsRemoved += admins.length - keptAdmins.length;
      await w.update(survey.ref, { memberUids: keepMembers, adminUids: keptAdmins });
    }
  }
  for (const jc of (await db.collection('joinCodes').get()).docs) {
    const codes = current.get(jc.get('surveyId'));
    const role = jc.get('role');
    if (!codes || codes[role === 'admin' ? 'adminCode' : 'surveyorCode'] !== jc.id) {
      report.strayJoinCodes++;
      await w.delete(jc.ref);
    }
  }
  await w.flush();
  return { ...report, writes: w.writes };
}

/**
 * strip-legacy-codes: remove the codes from survey documents (members can read
 * those; codes are for admins) once each survey has private/codes.
 */
export async function stripLegacyCodes({ db, apply = false }) {
  const w = new Writer(db, apply);
  const report = { surveys: 0, stripped: 0, keptNoPrivateCodes: 0 };
  for (const survey of (await db.collection('surveys').get()).docs) {
    report.surveys++;
    const d = survey.data();
    if (!('adminCode' in d) && !('surveyorCode' in d)) continue;
    if (!(await survey.ref.collection('private').doc('codes').get()).exists) {
      report.keptNoPrivateCodes++;
      continue;
    }
    report.stripped++;
    await w.update(survey.ref, { adminCode: FieldValue.delete(), surveyorCode: FieldValue.delete() });
  }
  await w.flush();
  return { ...report, writes: w.writes };
}

/** legacy-flag: set config/flags.legacyCodes (false at the switch-over). */
export async function setLegacyFlag({ db, apply = false, value }) {
  if (typeof value !== 'boolean') throw new Error('legacy-flag needs --value true|false');
  const w = new Writer(db, apply);
  await w.set(db.collection('config').doc('flags'), { legacyCodes: value }, { merge: true });
  await w.flush();
  return { legacyCodes: value, writes: w.writes };
}

export const MIGRATIONS = {
  'expires-at': backfillExpiresAt,
  membership: backfillMembership,
  'media-paths': migrateMediaPaths,
  reconcile: reconcileMembership,
  'strip-legacy-codes': stripLegacyCodes,
  'legacy-flag': setLegacyFlag,
};
