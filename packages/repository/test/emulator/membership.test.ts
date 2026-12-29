// The Firebase repositories and membership gateway, end to end against the
// Firestore emulator under one rules set (RULES=adoption | membership; the
// test:emulator script runs both). Each "device" is its own SDK instance with
// its own cache and network switch, so offline behaviour is real, not mocked.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocFromServer, getDocs, collection, query, where, setDoc, Timestamp } from 'firebase/firestore';
import {
  FieldValidator,
  SurveyService,
  SurveyNotFoundError,
  ConnectionRequiredError,
  InMemoryCodeDirectory,
  generateSurveyCode,
  type SurveyCodes,
} from '@bapp/domain';
import { InMemoryMediaRepository } from '../../src/in-memory';
import { FirebaseSurveyRepository } from '../../src/surveys/firebase-survey-repository';
import { FirebaseLocationRepository } from '../../src/locations/firebase-location-repository';
import { FirebaseSurveyorRepository } from '../../src/surveyors/firebase-surveyor-repository';
import { FirebaseObservationRepository } from '../../src/observations/firebase-observation-repository';
import { FirebaseMembershipGateway } from '../../src/membership/firebase-membership-gateway';
import { FirebaseAppFlags } from '../../src/config/app-flags';
import { setRepositoryLogger } from '../../src/config/logger';
import { createDevice, destroyAllDevices, goOffline, goOnline, synced, use, type Device } from './devices';
import { RULES, startRules } from './rules';

const DAY = 86_400_000;
const membershipRules = RULES === 'membership';

interface App {
  device: Device;
  service: SurveyService;
  surveys: FirebaseSurveyRepository;
  locations: FirebaseLocationRepository;
  gateway: FirebaseMembershipGateway;
  /** Run `fn` as this device. */
  as<T>(fn: (app: App) => Promise<T>): Promise<T>;
}

function app(uid: string | null, { legacyCodes = true } = {}): App {
  const device = createDevice(uid);
  const surveys = new FirebaseSurveyRepository({ legacyCodeFields: () => legacyCodes });
  const locations = new FirebaseLocationRepository();
  const gateway = new FirebaseMembershipGateway({ legacyLookup: () => legacyCodes, joinAckTimeoutMs: 5_000 });
  const service = new SurveyService(
    surveys,
    locations,
    new FirebaseSurveyorRepository(),
    new FirebaseObservationRepository(),
    new InMemoryMediaRepository(),
    new FieldValidator(),
    gateway,
    new InMemoryCodeDirectory(),
  );
  const self: App = {
    device, service, surveys, locations, gateway,
    as: async (fn) => { use(device); return fn(self); },
  };
  return self;
}

let env: RulesTestEnvironment;
beforeAll(async () => { env = await startRules(); });
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });
afterEach(async () => { await destroyAllDevices(); });

/** Read a document bypassing the rules (what's really on the server). */
async function serverDoc(path: string) {
  let data: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (ctx) => {
    const snap = await ctx.firestore().doc(path).get();
    data = snap.exists ? snap.data() : undefined;
  });
  return data;
}

async function serverCount(path: string): Promise<number> {
  let n = 0;
  await env.withSecurityRulesDisabled(async (ctx) => { n = (await ctx.firestore().collection(path).get()).size; });
  return n;
}

/** Seed documents bypassing the rules (data written by 1.0, or by a backfill). */
async function seed(docs: Record<string, Record<string, unknown>>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [path, data] of Object.entries(docs)) await ctx.firestore().doc(path).set(data);
  });
}

/** Poll until `check` holds (a retried write lands in its own time). */
async function eventually(check: () => Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function createOnline(admin: App) {
  return admin.as(async ({ service, device }) => {
    const survey = await service.createSurvey();
    await synced(device);
    const codes = await service.getCodes(survey.id);
    return { survey, codes };
  });
}

describe(`creating a survey (${RULES} rules)`, () => {
  it('makes the creator its first member and admin, with codes only they can read', async () => {
    const admin = app('admin-1');
    const { survey, codes } = await createOnline(admin);

    expect(survey.memberUids).toEqual(['admin-1']);
    expect(survey.adminUids).toEqual(['admin-1']);
    expect(codes.adminCode).toMatch(/^[a-z0-9]{6}$/);
    expect(codes.surveyorCode).not.toBe(codes.adminCode);
    const stored = await serverDoc(`surveys/${survey.id}`);
    expect(stored).toMatchObject({ createdBy: 'admin-1', memberUids: ['admin-1'], adminUids: ['admin-1'], termsVersion: 'draft-1' });
    expect(await serverDoc(`joinCodes/${codes.adminCode}`)).toMatchObject({ surveyId: survey.id, role: 'admin' });
    expect(await serverDoc(`joinCodes/${codes.surveyorCode}`)).toMatchObject({ surveyId: survey.id, role: 'surveyor' });
  });

  it('sets a deletion date 180 days out, on the survey, its codes and its children', async () => {
    const admin = app('admin-1');
    const before = Date.now();
    const { survey, codes } = await createOnline(admin);
    const location = await admin.as(async ({ service, device }) => {
      const l = await service.addLocation(survey.id, { name: 'North' });
      await synced(device);
      return l;
    });

    expect(survey.expiresAt!.getTime()).toBeGreaterThanOrEqual(before + 180 * DAY - 1000);
    expect(survey.expiresAt!.getTime()).toBeLessThanOrEqual(Date.now() + 180 * DAY);
    const expiry = (await serverDoc(`surveys/${survey.id}`))!.expiresAt as Timestamp;
    expect((await serverDoc(`surveys/${survey.id}/private/codes`))!.expiresAt).toEqual(expiry);
    expect((await serverDoc(`joinCodes/${codes.adminCode}`))!.expiresAt).toEqual(expiry);
    expect((await serverDoc(`surveys/${survey.id}/locations/${location.id}`))!.expiresAt).toEqual(expiry);
  });

  it('works offline: the survey is usable at once and syncs when the device reconnects', async () => {
    const admin = app('admin-1');
    const { survey, codes } = await admin.as(async ({ service, device }) => {
      await goOffline(device);
      const s = await service.createSurvey();
      await service.addLocation(s.id, { name: 'North' });
      const c = await service.getCodes(s.id);
      return { survey: s, codes: c };
    });
    expect(await serverDoc(`surveys/${survey.id}`)).toBeUndefined();

    await admin.as(async ({ device }) => { await goOnline(device); await synced(device); });
    expect(await serverDoc(`surveys/${survey.id}`)).toMatchObject({ memberUids: ['admin-1'] });
    expect(await serverCount(`surveys/${survey.id}/locations`)).toBe(1);

    const surveyor = app('surveyor-1');
    const context = await surveyor.as(({ service }) => service.joinSurvey(codes.surveyorCode));
    expect(context.locations.map((l) => l.name)).toEqual(['North']);
  });

  it('retries with new codes when codes chosen offline turn out to be taken', async () => {
    const other = app('admin-2');
    const taken = await createOnline(other);

    const admin = app('admin-1');
    const survey = await admin.as(async ({ surveys, device }) => {
      await goOffline(device);
      const s = await surveys.create({
        codes: { adminCode: taken.codes.adminCode, surveyorCode: generateSurveyCode() },
        expiresAt: new Date(Date.now() + 180 * DAY),
        termsVersion: 'draft-1',
        termsAcceptedAt: new Date(),
      });
      await goOnline(device);
      return s;
    });

    await admin.as(async ({ surveys }) => {
      await eventually(async () => (await serverDoc(`surveys/${survey.id}`)) !== undefined);
      const codes = (await surveys.getCodes(survey.id))!;
      expect(codes.adminCode).not.toBe(taken.codes.adminCode);
      expect(await serverDoc(`joinCodes/${codes.adminCode}`)).toMatchObject({ surveyId: survey.id, role: 'admin' });
    });
    // The other survey's code still points at the other survey.
    expect(await serverDoc(`joinCodes/${taken.codes.adminCode}`)).toMatchObject({ surveyId: taken.survey.id });
  });

  it('writes the legacy code fields only while the legacy flag is on', async () => {
    const withLegacy = await createOnline(app('admin-1', { legacyCodes: true }));
    const without = await createOnline(app('admin-2', { legacyCodes: false }));
    expect(await serverDoc(`surveys/${withLegacy.survey.id}`)).toMatchObject(withLegacy.codes);
    const stored = (await serverDoc(`surveys/${without.survey.id}`))!;
    expect(stored.adminCode).toBeUndefined();
    expect(stored.surveyorCode).toBeUndefined();
  });

  it('refuses to create a survey before the device has signed in', async () => {
    const device = app(null);
    await device.as(async ({ service }) => {
      await expect(service.createSurvey()).rejects.toMatchObject({ name: 'NotSignedInError' });
    });
  }, 15_000);
});

describe(`joining a survey (${RULES} rules)`, () => {
  it('lets a surveyor join with the surveyor code and do their work', async () => {
    const { survey, codes } = await createOnline(app('admin-1'));
    const surveyor = app('surveyor-1');

    await surveyor.as(async ({ service, device }) => {
      const context = await service.joinSurvey(codes.surveyorCode);
      expect(context.survey.memberUids).toEqual(['admin-1', 'surveyor-1']);
      expect(context.survey.adminUids).toEqual(['admin-1']);
      expect(service.isAdmin(context.survey)).toBe(false);

      const lead = await service.addSurveyor(survey.id, { name: 'Sam' });
      const location = await service.addLocation(survey.id, { name: 'East' });
      await service.addObservation({ surveyId: survey.id, locationId: location.id, surveyorId: lead.id });
      await service.completeSurveyor(survey.id, lead.id);
      await service.completeSurvey(survey.id);
      await synced(device);
    });
    expect(await serverDoc(`surveys/${survey.id}`)).toMatchObject({ status: 'completed' });
    expect(await serverCount(`surveys/${survey.id}/observations`)).toBe(1);
  });

  it('makes the holder of the admin code an admin', async () => {
    const { codes } = await createOnline(app('admin-1'));
    const second = app('admin-2');
    const context = await second.as(({ service }) => service.resumeSurvey(codes.adminCode));
    expect(context.survey.adminUids).toEqual(['admin-1', 'admin-2']);
    await second.as(async ({ service }) => {
      expect(await service.getCodes(context.survey.id)).toEqual(codes);
    });
  });

  it('accepts codes typed in capitals', async () => {
    const { codes } = await createOnline(app('admin-1'));
    const context = await app('surveyor-1').as(({ service }) => service.joinSurvey(codes.surveyorCode.toUpperCase()));
    expect(context.survey.memberUids).toContain('surveyor-1');
  });

  it("doesn't let a surveyor code in as an admin, or an unknown code in at all", async () => {
    const { codes } = await createOnline(app('admin-1'));
    const surveyor = app('surveyor-1');
    await surveyor.as(async ({ service }) => {
      await expect(service.resumeSurvey(codes.surveyorCode)).rejects.toBeInstanceOf(SurveyNotFoundError);
      await expect(service.joinSurvey('zzzzzz')).rejects.toBeInstanceOf(SurveyNotFoundError);
    });
  });

  it('tells "no such code" apart from "couldn\'t check" when offline', async () => {
    const { codes } = await createOnline(app('admin-1'));
    const surveyor = app('surveyor-1');
    await surveyor.as(async ({ service, device }) => {
      await goOffline(device);
      const error = await service.joinSurvey(codes.surveyorCode).catch((e) => e);
      expect(error).not.toBeInstanceOf(SurveyNotFoundError);
    });
  });

  it('lets a device that has joined re-enter its code offline', async () => {
    const { codes } = await createOnline(app('admin-1'));
    const surveyor = app('surveyor-1');
    await surveyor.as(async ({ service, device }) => {
      await service.joinSurvey(codes.surveyorCode);
      await goOffline(device);
      const context = await service.joinSurvey(codes.surveyorCode);
      expect(context.survey.memberUids).toContain('surveyor-1');
    });
  });

  it("hides surveys and their codes from devices that haven't joined", async () => {
    const { survey } = await createOnline(app('admin-1'));
    const stranger = app('stranger');
    await stranger.as(async ({ surveys }) => {
      if (membershipRules) {
        await expect(surveys.findById(survey.id)).rejects.toMatchObject({ code: 'permission-denied' });
      }
      expect(await surveys.getCodes(survey.id)).toBeNull();
    });
  });

  it("doesn't give a surveyor the codes", async () => {
    const { survey, codes } = await createOnline(app('admin-1'));
    const surveyor = app('surveyor-1');
    await surveyor.as(async ({ service }) => {
      await service.joinSurvey(codes.surveyorCode);
      await expect(service.getCodes(survey.id)).rejects.toThrow();
    });
  });
});

describe(`replacing codes (${RULES} rules)`, () => {
  it('stops the old codes working, and removes the chosen devices', async () => {
    const admin = app('admin-1');
    const { survey, codes } = await createOnline(admin);
    const keep = app('surveyor-keep');
    const remove = app('surveyor-remove');
    await keep.as(({ service }) => service.joinSurvey(codes.surveyorCode));
    await remove.as(({ service }) => service.joinSurvey(codes.surveyorCode));

    const next = await admin.as(async ({ service, device }) => {
      const n = await service.replaceCodes(survey.id, { removeUids: ['surveyor-remove'] });
      await synced(device);
      return n;
    });

    expect(next.adminCode).not.toBe(codes.adminCode);
    expect(next.surveyorCode).not.toBe(codes.surveyorCode);
    expect(await serverDoc(`joinCodes/${codes.adminCode}`)).toBeUndefined();
    expect(await serverDoc(`joinCodes/${codes.surveyorCode}`)).toBeUndefined();
    expect((await serverDoc(`surveys/${survey.id}`))!.memberUids).toEqual(['admin-1', 'surveyor-keep']);
    expect(await serverDoc(`surveys/${survey.id}/joins/surveyor-remove`)).toBeUndefined();

    await app('late').as(async ({ service }) => {
      await expect(service.joinSurvey(codes.surveyorCode)).rejects.toBeInstanceOf(SurveyNotFoundError);
      expect((await service.joinSurvey(next.surveyorCode)).survey.memberUids).toContain('late');
    });
    await keep.as(async ({ service }) => {
      expect((await service.getSurveyContext(survey.id)).survey.id).toBe(survey.id);
    });
    if (membershipRules) {
      // Its cached copy stays on the device; the server refuses it anything new.
      await expect(getDocFromServer(doc(remove.device.db, 'surveys', survey.id))).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(getDocFromServer(doc(remove.device.db, 'surveys', survey.id, 'locations', 'x'))).rejects.toMatchObject({ code: 'permission-denied' });
    }
  });

  it('signs out every other device', async () => {
    const admin = app('admin-1');
    const { survey, codes } = await createOnline(admin);
    await app('surveyor-1').as(({ service }) => service.joinSurvey(codes.surveyorCode));
    await app('admin-2').as(({ service }) => service.resumeSurvey(codes.adminCode));

    await admin.as(async ({ service, device }) => {
      await service.signOutOtherDevices(survey.id);
      await synced(device);
    });
    expect(await serverDoc(`surveys/${survey.id}`)).toMatchObject({ memberUids: ['admin-1'], adminUids: ['admin-1'] });
  });
});

describe(`losing access to a survey (${RULES} rules)`, () => {
  /** A surveyor device watching the survey, with its context updates and lost-access calls. */
  async function watching(device: App, surveyId: string) {
    const lost = vi.fn();
    const contexts: unknown[] = [];
    const unsubscribe = await device.as(async ({ service }) =>
      service.subscribeSurveyContext(surveyId, (c) => contexts.push(c), lost));
    await eventually(async () => contexts.length > 0);
    return { lost, unsubscribe };
  }

  // Found by e2e under the membership rules: the listeners can reach the server
  // before the create batch does, and the rules refuse to read a survey that
  // doesn't exist yet. That refusal isn't lost access.
  it('does not report a survey lost while its own create is still on its way', async () => {
    const admin = app('admin-1');
    const lost = vi.fn();
    const contexts: unknown[] = [];
    const unsubscribe = await admin.as(async ({ service }) => {
      const survey = await service.createSurvey();
      return service.subscribeSurveyContext(survey.id, (c) => contexts.push(c), lost);
    });
    await admin.as(({ device }) => synced(device));
    await new Promise((r) => setTimeout(r, 1500));

    expect(lost).not.toHaveBeenCalled();
    expect(contexts.length).toBeGreaterThan(0);
    unsubscribe();
  });

  // What AddSurveyorScreen does straight after create: watch the survey and add
  // its lead surveyor before the create has reached the server.
  it('shows the lead surveyor added while its own create is still on its way', async () => {
    const admin = app('admin-1');
    const lost = vi.fn();
    const contexts: { surveyors: { isLead: boolean }[] }[] = [];
    const unsubscribe = await admin.as(async ({ service }) => {
      const survey = await service.createSurvey();
      const stop = service.subscribeSurveyContext(survey.id, (c) => contexts.push(c), lost);
      await service.ensureLeadSurveyor(survey.id);
      return stop;
    });
    await admin.as(({ device }) => synced(device));

    await eventually(async () => contexts.at(-1)?.surveyors.some((s) => s.isLead) ?? false);
    await new Promise((r) => setTimeout(r, 1500));
    expect(contexts.at(-1)?.surveyors.filter((s) => s.isLead)).toHaveLength(1);
    expect(lost).not.toHaveBeenCalled();
    unsubscribe();
  });

  // Until the create reaches the server, nobody else can have joined or added
  // anything, so the device's own cache is the whole survey. Asking the server
  // anyway is refused under the membership rules and reported as a failure.
  it('reads a survey it has just created from its own cache, without asking the server', async () => {
    const errors: string[] = [];
    setRepositoryLogger({ log: () => {}, error: (_e, context) => errors.push(context) });
    try {
      const admin = app('admin-1');
      const lead = await admin.as(async ({ service }) => {
        const survey = await service.createSurvey();
        return service.ensureLeadSurveyor(survey.id);
      });
      await admin.as(({ device }) => synced(device));

      expect(lead?.isLead).toBe(true);
      expect(errors.filter((c) => c.startsWith('server read failed'))).toEqual([]);
    } finally {
      setRepositoryLogger(null);
    }
  });

  it('does not report a survey created offline as lost when the device reconnects', async () => {
    const admin = app('admin-1');
    const lost = vi.fn();
    const contexts: { surveyors: unknown[] }[] = [];
    const surveyId = await admin.as(async ({ service, device }) => {
      await goOffline(device);
      const survey = await service.createSurvey();
      await service.addSurveyor(survey.id, { name: 'Alice', isLead: true });
      return survey.id;
    });
    const unsubscribe = await admin.as(({ service }) =>
      service.subscribeSurveyContext(surveyId, (c) => contexts.push(c), lost));

    await admin.as(async ({ device }) => { await goOnline(device); await synced(device); });
    await new Promise((r) => setTimeout(r, 1500));

    expect(lost).not.toHaveBeenCalled();
    expect(contexts.at(-1)?.surveyors).toHaveLength(1);
    expect(await serverDoc(`surveys/${surveyId}`)).toMatchObject({ memberUids: ['admin-1'] });
    unsubscribe();
  });

  // Until its create reaches the server the survey is served from this device's
  // cache (listening would be refused, and online the SDK would hold the first
  // snapshot back for the server); once it lands, the server's view takes over.
  it('shows a survey created offline at once, and other devices\' changes once it reaches the server', async () => {
    const admin = app('admin-1');
    const lost = vi.fn();
    const contexts: { locations: { name: string }[]; surveyors: { isLead: boolean }[] }[] = [];
    const { surveyId, unsubscribe } = await admin.as(async ({ service, device }) => {
      await goOffline(device);
      const survey = await service.createSurvey();
      const stop = service.subscribeSurveyContext(survey.id, (c) => contexts.push(c), lost);
      await service.ensureLeadSurveyor(survey.id);
      return { surveyId: survey.id, unsubscribe: stop };
    });
    await eventually(async () => contexts.at(-1)?.surveyors.some((s) => s.isLead) ?? false);

    await admin.as(async ({ device }) => { await goOnline(device); await synced(device); });
    const codes = await admin.as(({ service }) => service.getCodes(surveyId));
    const surveyor = app('surveyor-1');
    await surveyor.as(async ({ service, device }) => {
      await service.joinSurvey(codes!.surveyorCode);
      await service.addLocation(surveyId, { name: 'East' });
      await synced(device);
    });

    await eventually(async () => contexts.at(-1)?.locations.some((l) => l.name === 'East') ?? false);
    expect(contexts.at(-1)?.surveyors.filter((s) => s.isLead)).toHaveLength(1);
    expect(lost).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('tells a watching device when the admin deletes the survey', async () => {
    const admin = app('admin-1');
    const { survey, codes } = await createOnline(admin);
    const surveyor = app('surveyor-1');
    await surveyor.as(({ service }) => service.joinSurvey(codes.surveyorCode));
    const { lost, unsubscribe } = await watching(surveyor, survey.id);

    await admin.as(({ service }) => service.deleteSurvey(survey.id));

    await eventually(async () => lost.mock.calls.length > 0);
    await new Promise((r) => setTimeout(r, 300));
    expect(lost).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('tells a removed device, and only that one, when the codes are replaced', async () => {
    const admin = app('admin-1');
    const { survey, codes } = await createOnline(admin);
    const keep = app('surveyor-keep');
    const remove = app('surveyor-remove');
    await keep.as(({ service }) => service.joinSurvey(codes.surveyorCode));
    await remove.as(({ service }) => service.joinSurvey(codes.surveyorCode));
    const kept = await watching(keep, survey.id);
    const removed = await watching(remove, survey.id);

    await admin.as(async ({ service, device }) => {
      await service.replaceCodes(survey.id, { removeUids: ['surveyor-remove'] });
      await synced(device);
    });

    await eventually(async () => removed.lost.mock.calls.length > 0);
    await new Promise((r) => setTimeout(r, 300));
    expect(removed.lost).toHaveBeenCalledTimes(1);
    expect(kept.lost).not.toHaveBeenCalled();
    kept.unsubscribe();
    removed.unsubscribe();
  });

  it("doesn't raise it for ordinary changes", async () => {
    const admin = app('admin-1');
    const { survey } = await createOnline(admin);
    const { lost, unsubscribe } = await watching(admin, survey.id);
    await admin.as(({ service }) => service.updateSurvey(survey.id, { name: 'Renamed' }));
    await new Promise((r) => setTimeout(r, 300));
    expect(lost).not.toHaveBeenCalled();
    unsubscribe();
  });

  it.runIf(membershipRules)('tells a device whose offline work is refused once it reconnects', async () => {
    const admin = app('admin-1');
    const { survey, codes } = await createOnline(admin);
    const surveyor = app('surveyor-1');
    await surveyor.as(({ service }) => service.joinSurvey(codes.surveyorCode));
    const { lost, unsubscribe } = await watching(surveyor, survey.id);
    unsubscribe();

    await goOffline(surveyor.device);
    await admin.as(async ({ service, device }) => {
      await service.signOutOtherDevices(survey.id);
      await synced(device);
    });
    // Queued offline, refused at sync: nothing is listening, so only the write tells us.
    const again = vi.fn();
    await surveyor.as(async ({ service }) => {
      await service.addLocation(survey.id, { name: 'North' });
    });
    const stop = await surveyor.as(async ({ surveys }) =>
      surveys.subscribeSurveyContext(survey.id, () => {}, again));
    await goOnline(surveyor.device);

    await eventually(async () => again.mock.calls.length > 0);
    expect(again).toHaveBeenCalledTimes(1);
    expect(lost).not.toHaveBeenCalled();
    stop();
  });
});

describe(`deleting a survey (${RULES} rules)`, () => {
  it('deletes the survey, its children, codes and membership records', async () => {
    const admin = app('admin-1');
    const { survey, codes } = await createOnline(admin);
    await app('surveyor-1').as(async ({ service, device }) => {
      await service.joinSurvey(codes.surveyorCode);
      const lead = await service.addSurveyor(survey.id, { name: 'Sam' });
      const location = await service.addLocation(survey.id, { name: 'East' });
      await service.addObservation({ surveyId: survey.id, locationId: location.id, surveyorId: lead.id });
      await synced(device);
    });

    await admin.as(({ service }) => service.deleteSurvey(survey.id));

    expect(await serverDoc(`surveys/${survey.id}`)).toBeUndefined();
    for (const sub of ['locations', 'surveyors', 'observations', 'private', 'joins']) {
      expect(await serverCount(`surveys/${survey.id}/${sub}`)).toBe(0);
    }
    expect(await serverDoc(`joinCodes/${codes.adminCode}`)).toBeUndefined();
    expect(await serverDoc(`joinCodes/${codes.surveyorCode}`)).toBeUndefined();
  });

  it('needs a connection', async () => {
    const admin = app('admin-1');
    const { survey } = await createOnline(admin);
    await admin.as(async ({ service, device }) => {
      await goOffline(device);
      await expect(service.deleteSurvey(survey.id)).rejects.toBeInstanceOf(ConnectionRequiredError);
    });
    expect(await serverDoc(`surveys/${survey.id}`)).toBeDefined();
  });

  it('is for admins only', async () => {
    const { survey, codes } = await createOnline(app('admin-1'));
    await app('surveyor-1').as(async ({ service }) => {
      await service.joinSurvey(codes.surveyorCode);
      await expect(service.deleteSurvey(survey.id)).rejects.toThrow(/admin/);
    });
    expect(await serverDoc(`surveys/${survey.id}`)).toBeDefined();
  });
});

/** A survey as 1.0 wrote it: random id, codes on the survey doc, no membership. */
async function seedLegacySurvey(id: string, codes: SurveyCodes, { backfilled }: { backfilled: boolean }) {
  const now = Timestamp.now();
  const survey: Record<string, unknown> = { ...codes, name: 'Old survey', status: 'active', data: {}, createdAt: now, updatedAt: now };
  const docs: Record<string, Record<string, unknown>> = {
    [`surveys/${id}/locations/loc-1`]: { id: 'loc-1', surveyId: id, name: 'Old location', data: {}, createdAt: now, updatedAt: now },
  };
  if (backfilled) {
    // What backfill-membership and backfill-expires-at leave behind.
    const expiresAt = Timestamp.fromMillis(Date.now() + 60 * DAY);
    Object.assign(survey, { memberUids: [], adminUids: [], createdBy: null, sidNonce: null, expiresAt });
    docs[`surveys/${id}/private/codes`] = { ...codes, expiresAt };
    docs[`joinCodes/${codes.adminCode}`] = { surveyId: id, role: 'admin', expiresAt };
    docs[`joinCodes/${codes.surveyorCode}`] = { surveyId: id, role: 'surveyor', expiresAt };
    docs[`surveys/${id}/locations/loc-1`].expiresAt = expiresAt;
  }
  docs[`surveys/${id}`] = survey;
  await seed(docs);
}

describe(`surveys created by 1.0 (${RULES} rules)`, () => {
  it('can be joined and worked on once backfilled', async () => {
    const codes = { adminCode: 'old111', surveyorCode: 'old222' };
    await seedLegacySurvey('legacy-1', codes, { backfilled: true });

    const admin = app('admin-1');
    const context = await admin.as(({ service }) => service.resumeSurvey(codes.adminCode));
    expect(context.survey.adminUids).toEqual(['admin-1']);
    expect(context.locations.map((l) => l.name)).toEqual(['Old location']);
    await admin.as(async ({ service, device }) => {
      await service.updateLocation('legacy-1', 'loc-1', { name: 'Renamed' });
      expect(await service.getCodes('legacy-1')).toEqual(codes);
      await synced(device);
    });
    expect(await serverDoc('surveys/legacy-1/locations/loc-1')).toMatchObject({ name: 'Renamed' });
  });

  it.runIf(!membershipRules)('can be joined before the backfill, through the legacy lookup', async () => {
    const codes = { adminCode: 'old333', surveyorCode: 'old444' };
    await seedLegacySurvey('legacy-2', codes, { backfilled: false });

    const surveyor = app('surveyor-1');
    const context = await surveyor.as(({ service }) => service.joinSurvey(codes.surveyorCode));
    expect(context.survey.memberUids).toEqual(['surveyor-1']);
    expect(context.survey.expiresAt).toBeNull();

    const admin = app('admin-1');
    await admin.as(async ({ service, device }) => {
      await service.resumeSurvey(codes.adminCode);
      expect(await service.getCodes('legacy-2')).toEqual(codes);
      await service.addLocation('legacy-2', { name: 'New' });
      await synced(device);
    });
  });

  it.runIf(!membershipRules)('ignores the legacy lookup once the flag is off', async () => {
    const codes = { adminCode: 'old555', surveyorCode: 'old666' };
    await seedLegacySurvey('legacy-3', codes, { backfilled: false });
    await app('surveyor-1', { legacyCodes: false }).as(async ({ service }) => {
      await expect(service.joinSurvey(codes.surveyorCode)).rejects.toBeInstanceOf(SurveyNotFoundError);
    });
  });
});

describe.runIf(!membershipRules)('1.0 and 1.1 side by side (adoption rules)', () => {
  // 1.0 finds a survey by querying the survey collection for its code.
  async function find10(device: Device, field: 'adminCode' | 'surveyorCode', code: string) {
    const snap = await getDocs(query(collection(device.db, 'surveys'), where(field, '==', code)));
    return snap.docs.map((d) => d.id);
  }

  it('lets 1.0 find, read and write a survey created by 1.1', async () => {
    const { survey, codes } = await createOnline(app('admin-1'));
    const old = createDevice('old-device');
    expect(await find10(old, 'surveyorCode', codes.surveyorCode)).toEqual([survey.id]);
    expect(await find10(old, 'adminCode', codes.adminCode)).toEqual([survey.id]);
    await setDoc(doc(old.db, 'surveys', survey.id, 'locations', 'from-10'), { id: 'from-10', surveyId: survey.id, name: 'From 1.0' });
    expect((await getDoc(doc(old.db, 'surveys', survey.id))).data()).toMatchObject({ status: 'draft' });

    const context = await app('admin-1').as(async ({ service }) => {
      await service.resumeSurvey(codes.adminCode);
      return service.getSurveyContext(survey.id);
    });
    expect(context.locations.map((l) => l.name)).toContain('From 1.0');
  });
});

describe(`adopting surveys used under 1.0 (${RULES} rules)`, () => {
  it(membershipRules
    ? 'is refused once the membership rules are live: the device has to enter its code again'
    : 'lets a 1.1 device join, without a code, the surveys it used under 1.0', async () => {
    const codes = { adminCode: 'old777', surveyorCode: 'old888' };
    await seedLegacySurvey('legacy-4', codes, { backfilled: true });
    const admin = app('old-admin');
    const surveyor = app('old-surveyor');
    const adopted = await admin.as(({ service }) => service.adoptSurvey('legacy-4', 'admin'));
    const adoptedSurveyor = await surveyor.as(({ service }) => service.adoptSurvey('legacy-4', 'surveyor'));
    expect(adopted).toBe(!membershipRules);
    expect(adoptedSurveyor).toBe(!membershipRules);
    if (!membershipRules) {
      expect(await serverDoc('surveys/legacy-4')).toMatchObject({ memberUids: ['old-admin', 'old-surveyor'], adminUids: ['old-admin'] });
    }
  });

  it.runIf(!membershipRules)('keeps working for a device after the switch-over, once adopted', async () => {
    const codes = { adminCode: 'old999', surveyorCode: 'old000' };
    await seedLegacySurvey('legacy-5', codes, { backfilled: false });
    const device = app('old-surveyor');
    expect(await device.as(({ service }) => service.adoptSurvey('legacy-5', 'surveyor'))).toBe(true);
    expect(await serverDoc('surveys/legacy-5')).toMatchObject({ memberUids: ['old-surveyor'] });
    expect(await serverDoc('surveys/legacy-5/joins/old-surveyor')).toMatchObject({ code: 'old000' });
  });
});

describe(`app settings (${RULES} rules)`, () => {
  it('defaults to keeping 1.0 lookups, and follows config/flags', async () => {
    const device = app('admin-1');
    const flags = new FirebaseAppFlags();
    await device.as(() => flags.refresh());
    expect(flags.legacyCodes()).toBe(true);
    const changed = vi.fn();
    flags.onChange(changed);
    await seed({ 'config/flags': { legacyCodes: false, minVersionIos: '1.1.0' } });
    await device.as(() => flags.refresh());
    expect(flags.legacyCodes()).toBe(false);
    expect(flags.text('minVersionIos')).toBe('1.1.0');
    expect(flags.text('minVersionAndroid')).toBeNull();
    expect(changed).toHaveBeenCalled();
  });

  it('keeps the last value offline', async () => {
    await seed({ 'config/flags': { legacyCodes: false } });
    const device = app('admin-1');
    const flags = new FirebaseAppFlags();
    await device.as(async ({ device: d }) => {
      await flags.refresh();
      await goOffline(d);
      await flags.refresh();
    });
    expect(flags.legacyCodes()).toBe(false);
  });
});
