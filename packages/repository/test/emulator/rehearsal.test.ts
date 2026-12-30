// A rehearsal of the whole Release A rollout against the emulator, through the
// app's real repositories: data written by 1.0, the adoption window (adoption
// rules, 1.0 and 1.1 side by side), the backfills, the switch-over scripts, and
// then the membership rules. Proves existing surveys stay usable by the people
// who had them, and by nobody else.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDocFromServer, getDocs, query, setDoc, updateDoc, arrayUnion, where, Timestamp } from 'firebase/firestore';
import { initializeApp as initializeAdmin, deleteApp as deleteAdmin, type App as AdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { FieldValidator, SurveyService, SurveyNotFoundError, InMemoryCodeDirectory } from '@bapp/domain';
import { InMemoryMediaRepository } from '../../src/in-memory';
import { FirebaseSurveyRepository } from '../../src/surveys/firebase-survey-repository';
import { FirebaseLocationRepository } from '../../src/locations/firebase-location-repository';
import { FirebaseSurveyorRepository } from '../../src/surveyors/firebase-surveyor-repository';
import { FirebaseObservationRepository } from '../../src/observations/firebase-observation-repository';
import { FirebaseMembershipGateway } from '../../src/membership/firebase-membership-gateway';
import { FirebaseAppFlags } from '../../src/config/app-flags';
import { createDevice, destroyAllDevices, synced, use, FIRESTORE_HOST, FIRESTORE_PORT, PROJECT_ID, type Device } from './devices';
import { RULES } from './rules';
// @ts-expect-error plain ES module without type declarations
import * as migrations from '../../../../firebase/admin/src/migrations.mjs';

const DAY = 86_400_000;
const FIREBASE_DIR = path.resolve(__dirname, '../../../../firebase');

async function loadRules(file: string): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(path.join(FIREBASE_DIR, file), 'utf8'), host: FIRESTORE_HOST, port: FIRESTORE_PORT },
  });
}

/** A 1.1 install: its own SDK instance, repositories and remembered codes. */
function install(uid: string) {
  const device = createDevice(uid);
  const flags = new FirebaseAppFlags();
  const service = new SurveyService(
    new FirebaseSurveyRepository({ legacyCodeFields: flags.legacyCodes }),
    new FirebaseLocationRepository(),
    new FirebaseSurveyorRepository(),
    new FirebaseObservationRepository(),
    new InMemoryMediaRepository(),
    new FieldValidator(),
    new FirebaseMembershipGateway({ legacyLookup: flags.legacyCodes, joinAckTimeoutMs: 5_000 }),
    new InMemoryCodeDirectory(),
  );
  const as = async <T>(fn: (s: SurveyService) => Promise<T>): Promise<T> => {
    use(device);
    await flags.refresh();
    return fn(service);
  };
  return { device, service, as };
}

describe.runIf(RULES === 'adoption')('the Release A rollout, rehearsed', () => {
  let env: RulesTestEnvironment;
  let admin: AdminApp;
  beforeAll(async () => {
    env = await loadRules('firestore.rules');
    await env.clearFirestore();
    admin = initializeAdmin({ projectId: PROJECT_ID }, 'rehearsal-admin');
  });
  afterAll(async () => {
    await destroyAllDevices();
    await deleteAdmin(admin);
    await env?.cleanup();
  });

  it('keeps every existing survey working for the people who had it, and for nobody else', async () => {
    const db = getAdminFirestore(admin);
    const run = async (name: string, extra: Record<string, unknown> = {}) =>
      migrations.MIGRATIONS[name]({ db, apply: true, ...extra });

    // --- Before: data written by 1.0 (no membership, codes on the survey) ---
    const now = Date.now();
    const recent = { adminCode: 'rec111', surveyorCode: 'rec222' };
    const old = { adminCode: 'old111', surveyorCode: 'old222' };
    const seed = (id: string, codes: typeof recent, createdAt: number) => env.withSecurityRulesDisabled(async (ctx) => {
      const f = ctx.firestore();
      await f.doc(`surveys/${id}`).set({ ...codes, name: id, status: 'active', data: {}, createdAt: Timestamp.fromMillis(createdAt), updatedAt: Timestamp.fromMillis(createdAt) });
      await f.doc(`surveys/${id}/locations/loc-${id}`).set({ id: `loc-${id}`, surveyId: id, name: 'Hedge', data: {}, createdAt: Timestamp.fromMillis(createdAt), updatedAt: Timestamp.fromMillis(createdAt) });
    });
    await seed('recent', recent, now - 20 * DAY);
    await seed('old', old, now - 200 * DAY);

    // --- Adoption window: adoption rules live, 1.1 rolling out ---
    // An admin updates to 1.1 early (before any backfill) and adopts their survey.
    const early = install('early-admin');
    expect(await early.as((s) => s.adoptSurvey('recent', 'admin'))).toBe(true);
    // Someone plants themselves in a survey while anyone can write membership.
    const intruder = createDevice('intruder');
    await updateDoc(doc(intruder.db, 'surveys', 'recent'), { memberUids: arrayUnion('intruder'), adminUids: arrayUnion('intruder') });
    // A 1.0 device keeps working, and can still find the survey by its code.
    const legacy = createDevice('still-on-1.0');
    expect((await getDocs(query(collection(legacy.db, 'surveys'), where('surveyorCode', '==', recent.surveyorCode)))).docs.map((d) => d.id)).toEqual(['recent']);
    await setDoc(doc(legacy.db, 'surveys', 'recent', 'locations', 'from-10'), { id: 'from-10', surveyId: 'recent', name: 'Pond' });

    // The backfills run.
    expect(await run('expires-at')).toMatchObject({ set: 2, grace: 1 });
    expect(await run('membership')).toMatchObject({ codesCreated: 2, joinCodesCreated: 4, conflicts: 0 });

    // A surveyor updates to 1.1 after the backfill and adopts the survey too.
    const lateSurveyor = install('late-surveyor');
    expect(await lateSurveyor.as((s) => s.adoptSurvey('recent', 'surveyor'))).toBe(true);
    await lateSurveyor.as(async (s) => { await s.addLocation('recent', { name: 'Barn' }); await synced(lateSurveyor.device); });

    // --- Switch-over: 1.0 retired, scripts run, membership rules deployed ---
    expect(await run('reconcile')).toMatchObject({ membersRemoved: 1, strayJoinCodes: 0 });
    expect(await run('strip-legacy-codes')).toMatchObject({ stripped: 2 });
    await run('legacy-flag', { value: false });
    await env.cleanup();
    env = await loadRules('firestore.membership.rules');

    // Both adopters keep the survey, with everything written before and during the window.
    const earlyAgain = install('early-admin');
    const context = await earlyAgain.as((s) => s.getSurveyContext('recent'));
    expect(context.locations.map((l) => l.name).sort()).toEqual(['Barn', 'Hedge', 'Pond']);
    expect(context.survey.memberUids).toEqual(['early-admin', 'late-surveyor']);
    expect(await earlyAgain.as((s) => s.getCodes('recent'))).toEqual(recent);
    const surveyorAgain = install('late-surveyor');
    await surveyorAgain.as(async (s) => {
      await s.addLocation('recent', { name: 'Copse' });
      await synced(surveyorAgain.device);
    });

    // The intruder is out.
    await expect(getDocFromServer(doc(intruder.db, 'surveys', 'recent'))).rejects.toMatchObject({ code: 'permission-denied' });

    // Someone who never adopted (their phone stayed on 1.0) gets back in with the code, now found through joinCodes.
    const returning = install('was-on-1.0');
    expect(await returning.as((s) => s.adoptSurvey('recent', 'surveyor'))).toBe(false);
    const rejoined = await returning.as((s) => s.joinSurvey(recent.surveyorCode));
    expect(rejoined.locations.length).toBe(4);

    // The old survey is still there, deleted after the grace period rather than at once.
    const oldAdmin = install('old-admin');
    const oldContext = await oldAdmin.as((s) => s.resumeSurvey(old.adminCode));
    expect(oldContext.survey.expiresAt!.getTime()).toBeGreaterThan(now + 29 * DAY);

    // Codes are no longer on the survey documents, which members can read.
    const raw = await getDocFromServer(doc(surveyorAgain.device.db, 'surveys', 'recent'));
    expect(raw.data()).not.toHaveProperty('adminCode');
    expect(raw.data()).not.toHaveProperty('surveyorCode');

    // And a stranger with no code sees nothing.
    const stranger = install('stranger');
    await expect(getDocFromServer(doc(stranger.device.db, 'surveys', 'recent'))).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(stranger.as((s) => s.joinSurvey('zzz999'))).rejects.toBeInstanceOf(SurveyNotFoundError);
  });
});

export type { Device };
