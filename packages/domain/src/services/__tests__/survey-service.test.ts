import { describe, it, expect, vi } from 'vitest';
import { SurveyService } from '../survey-service';
import { NoOpValidator } from '../../validation';
import { FieldValidator } from '../../field-validator';
import { ValidationError } from '../../validation-error';
import type { SurveyContext } from '../../survey-context';
import type { SurveyChange, SurveyValidator } from '../../validation';
import type { MediaRepository, UploadResult } from '../../repositories/media-repository';
import {
  InMemorySurveyRepository,
  InMemoryLocationRepository,
  InMemorySurveyorRepository,
  InMemoryObservationRepository,
  InMemoryMediaRepository,
  InMemoryMembershipGateway,
} from '@bapp/repository';
import { InMemoryCodeDirectory, NotSignedInError, SURVEY_RETENTION_DAYS, CURRENT_TERMS_VERSION } from '../../membership';
import { SurveyNotFoundError } from '../../survey-not-found-error';

/** An in-memory backend shared by several "devices" (services with their own uid and code directory). */
function createBackend() {
  const locationRepo = new InMemoryLocationRepository();
  const surveyorRepo = new InMemorySurveyorRepository();
  const observationRepo = new InMemoryObservationRepository();
  const mediaRepo = new InMemoryMediaRepository();
  let activeUid: string | null = 'admin-device';
  const identity = { currentUid: () => activeUid };
  const surveyRepo = new InMemorySurveyRepository(locationRepo, surveyorRepo, observationRepo, identity);
  const gateway = new InMemoryMembershipGateway(surveyRepo, null);
  const device = (uid: string | null, { validator, clock }: { validator?: SurveyValidator; clock?: () => Date } = {}) => {
    const codeDirectory = new InMemoryCodeDirectory();
    const membership = {
      currentUid: () => uid,
      waitForUid: async () => uid,
      lookup: (code: string) => gateway.lookup(code),
      join: async (surveyId: string, code: string, role: 'admin' | 'surveyor') => { gateway.signInAs(uid); return gateway.join(surveyId, code, role); },
      replaceCodes: async (...args: Parameters<InMemoryMembershipGateway['replaceCodes']>) => gateway.replaceCodes(...args),
      legacyCode: (surveyId: string, role: 'admin' | 'surveyor') => gateway.legacyCode(surveyId, role),
    };
    const service = new SurveyService(
      surveyRepo, locationRepo, surveyorRepo, observationRepo, mediaRepo,
      validator ?? new NoOpValidator(), membership, codeDirectory, clock,
    );
    // Every call on this device acts as its uid.
    const asDevice = new Proxy(service, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => { activeUid = uid; return value.apply(target, args); };
      },
    });
    return { service: asDevice, codeDirectory, membership };
  };
  return { gateway, surveyRepo, locationRepo, surveyorRepo, observationRepo, mediaRepo, device };
}

function createService(validator?: SurveyValidator) {
  const backend = createBackend();
  const { service } = backend.device('admin-device', { validator });
  return { ...backend, service };
}

/**
 * A stub media repo whose uploads always resolve `processing` (renderRef null) —
 * modelling the server-deferred rasterization path (a PDF/HEIC uploaded without
 * an on-device rasterizer). Records every `delete` so tests can assert whether GC
 * of a superseded media group was triggered.
 */
class ProcessingMediaRepository implements MediaRepository {
  readonly deleted: string[] = [];
  async upload(path: string): Promise<UploadResult> {
    return { sourceRef: path, renderRef: null, status: 'processing' };
  }
  async getDownloadUrl(reference: string): Promise<string> {
    return `stub://${reference}`;
  }
  async read(): Promise<Uint8Array> {
    return new Uint8Array();
  }
  async delete(reference: string): Promise<void> {
    this.deleted.push(reference);
  }
  async deleteAll(): Promise<void> {}
  async clearCache(): Promise<void> {}
}

function createServiceWithProcessingMedia() {
  const locationRepo = new InMemoryLocationRepository();
  const surveyorRepo = new InMemorySurveyorRepository();
  const observationRepo = new InMemoryObservationRepository();
  const mediaRepo = new ProcessingMediaRepository();
  const surveyRepo = new InMemorySurveyRepository(locationRepo, surveyorRepo, observationRepo);
  const service = new SurveyService(
    surveyRepo, locationRepo, surveyorRepo, observationRepo, mediaRepo,
    new NoOpValidator(), new InMemoryMembershipGateway(surveyRepo),
  );
  return { service, mediaRepo };
}

describe('SurveyService', () => {
  describe('createSurvey', () => {
    it('creates a draft survey with this device as its admin and member', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      expect(survey.id).toBeDefined();
      expect(survey.status).toBe('draft');
      expect(survey.adminUids).toEqual(['admin-device']);
      expect(survey.memberUids).toEqual(['admin-device']);
      expect(service.isAdmin(survey)).toBe(true);
    });

    it('keeps the codes off the survey; admins read them separately', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      expect(survey).not.toHaveProperty('adminCode');
      expect(survey).not.toHaveProperty('surveyorCode');
      const codes = await service.getCodes(survey.id);
      expect(codes.adminCode).toMatch(/^[a-z0-9]{6}$/);
      expect(codes.surveyorCode).toMatch(/^[a-z0-9]{6}$/);
      expect(codes.adminCode).not.toBe(codes.surveyorCode);
    });

    it('generates different codes per survey', async () => {
      const { service } = createService();
      const a = await service.getCodes((await service.createSurvey()).id);
      const b = await service.getCodes((await service.createSurvey()).id);
      expect(a.adminCode).not.toBe(b.adminCode);
      expect(a.surveyorCode).not.toBe(b.surveyorCode);
    });

    it('sets the deletion date and records the accepted terms', async () => {
      const now = new Date('2027-03-01T10:00:00Z');
      const backend = createBackend();
      const { service } = backend.device('admin-device', { clock: () => now });
      const survey = await service.createSurvey();
      expect(survey.expiresAt?.getTime()).toBe(now.getTime() + SURVEY_RETENTION_DAYS * 86400000);
      expect(survey.termsVersion).toBe(CURRENT_TERMS_VERSION);
      expect(survey.termsAcceptedAt?.getTime()).toBe(now.getTime());
    });

    it("still creates a survey when the code check can't reach the backend (offline)", async () => {
      const { service, gateway } = createService();
      gateway.offline = true;
      const survey = await service.createSurvey();
      gateway.offline = false;
      expect(await service.getCodes(survey.id)).toEqual({
        adminCode: expect.stringMatching(/^[a-z0-9]{6}$/),
        surveyorCode: expect.stringMatching(/^[a-z0-9]{6}$/),
      });
    });

    it("can't create before the device has ever signed in (first launch offline)", async () => {
      const backend = createBackend();
      const { service } = backend.device(null);
      await expect(service.createSurvey()).rejects.toBeInstanceOf(NotSignedInError);
    });
  });

  describe('addVisit', () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const SITE = { name: 'Old Mill Barn', postcode: 'SW1A 1AA', sitePin: { latitude: 51.5, longitude: -0.14 } };
    const DATE = new Date('2027-08-12T00:00:00Z');

    async function surveyedSite(service: SurveyService) {
      const survey = await service.createSurvey();
      await service.updateSurvey(survey.id, {
        ...SITE, date: new Date('2027-06-14T00:00:00Z'), status: 'active',
        startWeather: { temperature: '12', wind: '1', humidity: '60', rain: 'Dry', cloudCover: '1' },
      });
      await service.setBoundaryImage(survey.id, 'plan.png', PNG);
      const north = await service.addLocation(survey.id, {
        name: 'North', boundaryPosition: { x: 0.2, y: 0.3 }, notes: [{ text: 'Gate locked', time: DATE }],
      });
      const south = await service.addLocation(survey.id, { boundaryPosition: { x: 0.7, y: 0.8 } });
      const lead = await service.addSurveyor(survey.id, { name: 'Ana', isLead: true, locationId: north.id });
      const second = await service.addSurveyor(survey.id, { name: 'Ben', locationId: south.id });
      return { survey, north, south, lead, second };
    }

    const positions = ({ surveyors, locations }: SurveyContext) => surveyors.map((s) => ({
      name: s.name, isLead: s.isLead, at: locations.find((l) => l.id === s.locationId)?.boundaryPosition ?? null,
    })).sort((a, b) => Number(b.isLead) - Number(a.isLead));

    it('creates a linked survey for the same site, with new codes and the same deletion date', async () => {
      const { service } = createService();
      const { survey: source } = await surveyedSite(service);

      const { survey, boundaryCopied } = await service.addVisit(source.id, { ...SITE, date: DATE });

      const original = await service.getSurvey(source.id);
      expect(survey).toMatchObject({
        ...SITE, date: DATE, status: 'draft', startTime: null, startWeather: null, endWeather: null,
        projectId: original.projectId, expiresAt: original.expiresAt, adminUids: ['admin-device'], memberUids: ['admin-device'],
      });
      expect(original.projectId).toMatch(/^[0-9a-f]{32}$/);
      expect(boundaryCopied).toBe(true);
      const codes = [await service.getCodes(source.id), await service.getCodes(survey.id)];
      expect(new Set(codes.flatMap((c) => [c.adminCode, c.surveyorCode])).size).toBe(4);
    });

    it("copies the boundary into the visit's own storage, so deleting one visit leaves the other whole", async () => {
      const { service, mediaRepo } = createService();
      const { survey: source } = await surveyedSite(service);
      const { survey } = await service.addVisit(source.id, SITE);

      expect(survey.boundary?.renderRef).toBe(`surveys/${survey.id}/boundary/plan.png`);
      await service.deleteSurvey(source.id);
      expect(await mediaRepo.read(survey.boundary!.renderRef!)).toEqual(PNG);
    });

    it('copies where surveyors stood, but not their names, notes or photos', async () => {
      const { service } = createService();
      const { survey: source, lead, north } = await surveyedSite(service);
      const { survey } = await service.addVisit(source.id, SITE);

      const visit = await service.getSurveyContext(survey.id);
      expect(positions(visit)).toEqual([
        { name: '', isLead: true, at: { x: 0.2, y: 0.3 } },
        { name: '', isLead: false, at: { x: 0.7, y: 0.8 } },
      ]);
      expect(visit.surveyors.map((s) => s.id)).not.toContain(lead.id);
      expect(visit.locations.map((l) => l.id)).not.toContain(north.id);
      expect(visit.locations.every((l) => l.name === null && l.notes === null && l.frontViewImage === null)).toBe(true);
      expect(visit.observations).toEqual([]);
    });

    it('lets the team change on either visit without touching the other', async () => {
      const { service } = createService();
      const { survey: source, second, south } = await surveyedSite(service);
      const { survey } = await service.addVisit(source.id, SITE);
      const before = positions(await service.getSurveyContext(source.id));
      const visit = await service.getSurveyContext(survey.id);
      const [lead, other] = [visit.surveyors.find((s) => s.isLead)!, visit.surveyors.find((s) => !s.isLead)!];

      await service.updateSurveyor(survey.id, lead.id, { name: 'Cara' });
      await service.updateLocation(survey.id, lead.locationId!, { boundaryPosition: { x: 0.5, y: 0.5 } });
      await service.removeSurveyor(survey.id, other.id);
      await service.removeLocation(survey.id, other.locationId!);
      expect(positions(await service.getSurveyContext(source.id))).toEqual(before);

      await service.removeSurveyor(source.id, second.id);
      await service.removeLocation(source.id, south.id);
      expect(positions(await service.getSurveyContext(survey.id))).toEqual([
        { name: 'Cara', isLead: true, at: { x: 0.5, y: 0.5 } },
      ]);
    });

    it('skips surveyors removed from the earlier visit, and always has a lead slot', async () => {
      const { service } = createService();
      const { survey: source, lead, north } = await surveyedSite(service);
      await service.addObservation({ surveyId: source.id, locationId: north.id, surveyorId: lead.id });
      await service.removeSurveyor(source.id, lead.id);

      const { survey } = await service.addVisit(source.id, SITE);

      expect(positions(await service.getSurveyContext(survey.id))).toEqual([
        { name: '', isLead: true, at: null },
        { name: '', isLead: false, at: { x: 0.7, y: 0.8 } },
      ]);
    });

    it.each([
      ['there is none', async (service: SurveyService, id: string) => { await service.updateSurvey(id, { boundary: null }); }],
      ['it is still processing', async (service: SurveyService, id: string) => {
        await service.updateSurvey(id, { boundary: { sourceRef: 'plan.pdf', renderRef: null, status: 'processing' } });
      }],
      ["it can't be read (offline and not on this phone)", async (service: SurveyService, id: string) => {
        await service.updateSurvey(id, { boundary: { sourceRef: 'gone.png', renderRef: 'gone.png', status: 'ready' } });
      }],
    ])('leaves out the boundary and positions when %s', async (_case, arrange) => {
      const { service } = createService();
      const { survey: source } = await surveyedSite(service);
      await arrange(service, source.id);

      const { survey, boundaryCopied } = await service.addVisit(source.id, SITE);

      expect(boundaryCopied).toBe(false);
      expect(survey.boundary).toBeNull();
      const visit = await service.getSurveyContext(survey.id);
      expect(positions(visit)).toEqual([{ name: '', isLead: true, at: null }]);
      expect(visit.locations).toEqual([]);
    });

    it('links an older survey that has no project yet, and reuses the link for later visits', async () => {
      const { service, surveyRepo } = createService();
      const { survey: source } = await surveyedSite(service);
      await surveyRepo.update(source.id, { projectId: null });

      const first = await service.addVisit(source.id, SITE);
      const second = await service.addVisit(first.survey.id, SITE);

      expect(first.survey.projectId).toBeTruthy();
      expect((await service.getSurvey(source.id)).projectId).toBe(first.survey.projectId);
      expect(second.survey.projectId).toBe(first.survey.projectId);
    });

    it('gives the visit the normal deletion date when the earlier survey has none', async () => {
      const now = new Date('2027-03-01T10:00:00Z');
      const { service } = createBackend().device('admin-device', { clock: () => now });
      const { survey: source } = await surveyedSite(service);
      await service.updateSurvey(source.id, { expiresAt: null as unknown as Date });

      const { survey } = await service.addVisit(source.id, SITE);
      expect(survey.expiresAt).toEqual(new Date(now.getTime() + SURVEY_RETENTION_DAYS * 86400000));
    });

    it('creates nothing when the deletion date has passed, the details are invalid, or the device is no admin', async () => {
      let now = new Date('2027-03-01T10:00:00Z');
      const backend = createBackend();
      const { service } = backend.device('admin-device', { clock: () => now, validator: new FieldValidator() });
      const { survey: source } = await surveyedSite(service);
      const { surveyorCode } = await service.getCodes(source.id);
      const surveyor = backend.device('surveyor-device').service;
      await surveyor.joinSurvey(surveyorCode);
      const create = vi.spyOn(backend.surveyRepo, 'create');

      await expect(surveyor.addVisit(source.id, SITE)).rejects.toThrow('Only an admin');
      await expect(service.addVisit(source.id, { ...SITE, postcode: 'nope' })).rejects.toBeInstanceOf(ValidationError);
      now = new Date('2028-03-01T10:00:00Z');
      await expect(service.addVisit(source.id, SITE)).rejects.toThrow('deletion date has passed');
      expect(create).not.toHaveBeenCalled();
    });
  });

  describe('creating a survey offline', () => {
    it("doesn't ask the server whether its new codes are taken", async () => {
      const backend = createBackend();
      const { service } = backend.device('admin-device');
      const lookup = vi.spyOn(backend.gateway, 'lookup');
      const survey = await service.createSurvey();
      const codes = await service.getCodes(survey.id);
      expect(lookup).not.toHaveBeenCalled();
      expect(codes.adminCode).not.toBe(codes.surveyorCode);
    });
  });

  describe('losing access to a survey', () => {
    const joined = async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const surveyor = backend.device('surveyor-device').service;
      const survey = await admin.createSurvey();
      const { surveyorCode } = await admin.getCodes(survey.id);
      await surveyor.joinSurvey(surveyorCode);
      return { admin, surveyor, survey };
    };

    it("tells a surveyor's device when the admin deletes the survey", async () => {
      const { admin, surveyor, survey } = await joined();
      const lost = vi.fn();
      const unsubscribe = surveyor.subscribeSurveyContext(survey.id, () => {}, lost);
      await admin.deleteSurvey(survey.id);
      expect(lost).toHaveBeenCalledTimes(1);
      unsubscribe();
    });

    it('tells a device when its access is removed by new codes', async () => {
      const { admin, surveyor, survey } = await joined();
      const lost = vi.fn();
      const unsubscribe = surveyor.subscribeSurveyContext(survey.id, () => {}, lost);
      await admin.signOutOtherDevices(survey.id);
      expect(lost).toHaveBeenCalledTimes(1);
      unsubscribe();
    });

    it("doesn't tell the device that deleted the survey", async () => {
      const { admin, survey } = await joined();
      const lost = vi.fn();
      const unsubscribe = admin.subscribeSurveyContext(survey.id, () => {}, lost);
      await admin.deleteSurvey(survey.id);
      expect(lost).not.toHaveBeenCalled();
      unsubscribe();
    });

    it('forgetting a survey drops its remembered codes from this device', async () => {
      const { admin, surveyor, survey } = await joined();
      const { surveyorCode } = await admin.getCodes(survey.id);
      await surveyor.forgetSurvey(survey.id);
      await admin.deleteSurvey(survey.id);
      await expect(surveyor.joinSurvey(surveyorCode)).rejects.toBeInstanceOf(SurveyNotFoundError);
    });
  });

  describe('joining with a code', () => {
    it('a surveyor code makes another device a member, not an admin', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const surveyor = backend.device('surveyor-device').service;
      const survey = await admin.createSurvey();
      const { surveyorCode } = await admin.getCodes(survey.id);
      const ctx = await surveyor.joinSurvey(surveyorCode);
      expect(ctx.survey.id).toBe(survey.id);
      expect(ctx.survey.memberUids).toContain('surveyor-device');
      expect(ctx.survey.adminUids).not.toContain('surveyor-device');
      await expect(surveyor.getCodes(survey.id)).rejects.toThrow();
    });

    it('the admin code makes another device an admin', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const second = backend.device('second-admin').service;
      const survey = await admin.createSurvey();
      const { adminCode } = await admin.getCodes(survey.id);
      const ctx = await second.resumeSurvey(adminCode);
      expect(ctx.survey.adminUids).toContain('second-admin');
      await expect(second.getCodes(survey.id)).resolves.toEqual(await admin.getCodes(survey.id));
    });

    it('accepts codes with surrounding whitespace and mixed case', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const survey = await admin.createSurvey();
      const { adminCode, surveyorCode } = await admin.getCodes(survey.id);
      const other = backend.device('other').service;
      await expect(other.joinSurvey(`  ${surveyorCode.toUpperCase()}  `)).resolves.toMatchObject({ survey: { id: survey.id } });
      await expect(other.resumeSurvey(` ${adminCode.toUpperCase()}`)).resolves.toMatchObject({ survey: { id: survey.id } });
    });

    it('rejects an unknown code as "not found"', async () => {
      const { service } = createService();
      await expect(service.joinSurvey('badcod')).rejects.toBeInstanceOf(SurveyNotFoundError);
      await expect(service.resumeSurvey('badcod')).rejects.toBeInstanceOf(SurveyNotFoundError);
    });

    it('a code only works on its own screen: an admin code is not a surveyor code, and vice versa', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const other = backend.device('other').service;
      const survey = await admin.createSurvey();
      const { adminCode, surveyorCode } = await admin.getCodes(survey.id);
      await expect(other.joinSurvey(adminCode)).rejects.toBeInstanceOf(SurveyNotFoundError);
      await expect(other.resumeSurvey(surveyorCode)).rejects.toBeInstanceOf(SurveyNotFoundError);
    });

    it('passes a connection failure through rather than reporting "not found"', async () => {
      const { service, gateway } = createService();
      gateway.offline = true;
      await expect(service.joinSurvey('abc123')).rejects.toMatchObject({ code: 'unavailable' });
    });

    it('a code this device has used before works again offline', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const surveyor = backend.device('surveyor-device').service;
      const survey = await admin.createSurvey();
      const { surveyorCode } = await admin.getCodes(survey.id);
      await surveyor.joinSurvey(surveyorCode);
      backend.gateway.offline = true;
      await expect(surveyor.joinSurvey(surveyorCode)).resolves.toMatchObject({ survey: { id: survey.id } });
    });

    it('the creating device can resume its own survey offline with its admin code', async () => {
      const { service, gateway } = createService();
      const survey = await service.createSurvey();
      const { adminCode } = await service.getCodes(survey.id);
      gateway.offline = true;
      await expect(service.resumeSurvey(adminCode)).resolves.toMatchObject({ survey: { id: survey.id } });
    });

    it("doesn't rejoin when the device is already a member", async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device');
      const survey = await admin.service.createSurvey();
      const { adminCode } = await admin.service.getCodes(survey.id);
      const join = vi.spyOn(admin.membership, 'join');
      await admin.service.resumeSurvey(adminCode);
      expect(join).not.toHaveBeenCalled();
    });

    it("can't join before the device has ever signed in", async () => {
      const backend = createBackend();
      await expect(backend.device(null).service.joinSurvey('abc123')).rejects.toBeInstanceOf(NotSignedInError);
    });
  });

  describe('adopting surveys used under 1.0', () => {
    // 1.0 had no membership: a device that used a survey under 1.0 joins it with
    // the code still on the survey document, while that's readable (adoption window).
    it('makes an admin from 1.0 an admin, able to see the codes and re-enter offline', async () => {
      const backend = createBackend();
      const { service, codeDirectory } = backend.device('old-admin');
      await expect(service.adoptSurvey('bift', 'admin')).resolves.toBe(true);
      const survey = await service.getSurvey('bift');
      expect(survey.adminUids).toEqual(['old-admin']);
      expect(survey.memberUids).toEqual(['old-admin']);
      expect(await service.getCodes('bift')).toEqual({ adminCode: 'abcdef', surveyorCode: '123456' });
      expect(await codeDirectory.get('abcdef')).toEqual({ surveyId: 'bift', role: 'admin' });
    });

    it('makes a surveyor from 1.0 a member only', async () => {
      const backend = createBackend();
      const { service } = backend.device('old-surveyor');
      await expect(service.adoptSurvey('bift', 'surveyor')).resolves.toBe(true);
      const survey = await service.getSurvey('bift');
      expect(survey.memberUids).toEqual(['old-surveyor']);
      expect(survey.adminUids).toEqual([]);
    });

    it("doesn't join again when the device is already in", async () => {
      const backend = createBackend();
      const { service, membership } = backend.device('admin-device');
      const created = await service.createSurvey();
      const join = vi.spyOn(membership, 'join');
      await expect(service.adoptSurvey(created.id, 'admin')).resolves.toBe(true);
      expect(join).not.toHaveBeenCalled();
    });

    it('reports false, without throwing, when the code is no longer readable or the device is offline', async () => {
      const backend = createBackend();
      const { service, membership } = backend.device('late');
      vi.spyOn(membership, 'legacyCode').mockResolvedValueOnce(null);
      await expect(service.adoptSurvey('bift', 'surveyor')).resolves.toBe(false);
      vi.spyOn(membership, 'legacyCode').mockRejectedValueOnce(Object.assign(new Error('offline'), { code: 'unavailable' }));
      await expect(service.adoptSurvey('bift', 'surveyor')).resolves.toBe(false);
      expect((await service.getSurvey('bift')).memberUids).toEqual([]);
    });

    it('reports false before the device has signed in', async () => {
      const backend = createBackend();
      const { service } = backend.device(null);
      await expect(service.adoptSurvey('bift', 'surveyor')).resolves.toBe(false);
    });
  });

  describe('new codes and removing devices', () => {
    it('new codes replace the old ones; existing members keep access', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const surveyor = backend.device('surveyor-device').service;
      const latecomer = backend.device('latecomer').service;
      const survey = await admin.createSurvey();
      const old = await admin.getCodes(survey.id);
      await surveyor.joinSurvey(old.surveyorCode);
      const next = await admin.replaceCodes(survey.id);
      expect(next.adminCode).not.toBe(old.adminCode);
      expect(next.surveyorCode).not.toBe(old.surveyorCode);
      await expect(latecomer.joinSurvey(old.surveyorCode)).rejects.toBeInstanceOf(SurveyNotFoundError);
      await expect(latecomer.joinSurvey(next.surveyorCode)).resolves.toBeDefined();
      expect((await admin.getSurvey(survey.id)).memberUids).toContain('surveyor-device');
    });

    it('"sign out other devices" removes everyone else, admins included', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const survey = await admin.createSurvey();
      const codes = await admin.getCodes(survey.id);
      await backend.device('s1').service.joinSurvey(codes.surveyorCode);
      await backend.device('a2').service.resumeSurvey(codes.adminCode);
      await admin.signOutOtherDevices(survey.id);
      const after = await admin.getSurvey(survey.id);
      expect(after.memberUids).toEqual(['admin-device']);
      expect(after.adminUids).toEqual(['admin-device']);
    });

    it('a surveyor cannot issue new codes', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const surveyor = backend.device('surveyor-device').service;
      const survey = await admin.createSurvey();
      await surveyor.joinSurvey((await admin.getCodes(survey.id)).surveyorCode);
      await expect(surveyor.replaceCodes(survey.id)).rejects.toThrow();
    });
  });

  describe('deleteSurvey', () => {
    it('deletes the media, then the survey with its children and codes', async () => {
      const { service, surveyRepo, locationRepo, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const { surveyorCode } = await service.getCodes(survey.id);
      const loc = await service.addLocation(survey.id, {});
      await service.setLocationImage(survey.id, loc.id, 'front.png', new Uint8Array([1]), 'frontView');
      await service.setBoundaryImage(survey.id, 'b.png', new Uint8Array([1]));
      expect(mediaRepo.references().some((r) => r.startsWith(`surveys/${survey.id}/`))).toBe(true);

      await service.deleteSurvey(survey.id);

      expect(await surveyRepo.findById(survey.id)).toBeNull();
      expect(await locationRepo.findBySurveyId(survey.id)).toEqual([]);
      expect(mediaRepo.references().filter((r) => r.includes(survey.id))).toEqual([]);
      await expect(service.joinSurvey(surveyorCode)).rejects.toBeInstanceOf(SurveyNotFoundError);
    });

    it('also deletes media stored at the old, pre-survey paths', async () => {
      const { service, mediaRepo, locationRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const old = await mediaRepo.upload(`locations/${loc.id}/frontView/old.png`, new Uint8Array([1]));
      await locationRepo.update(survey.id, loc.id, { frontViewImage: { ...old, error: null } });
      await service.deleteSurvey(survey.id);
      expect(mediaRepo.references()).not.toContain(old.sourceRef);
    });

    it('only an admin can delete', async () => {
      const backend = createBackend();
      const admin = backend.device('admin-device').service;
      const surveyor = backend.device('surveyor-device').service;
      const survey = await admin.createSurvey();
      await surveyor.joinSurvey((await admin.getCodes(survey.id)).surveyorCode);
      await expect(surveyor.deleteSurvey(survey.id)).rejects.toThrow(ValidationError);
      expect(await backend.surveyRepo.findById(survey.id)).not.toBeNull();
    });

    it('stops before deleting anything if the media cannot be deleted (offline)', async () => {
      const { service, surveyRepo, mediaRepo } = createService();
      const survey = await service.createSurvey();
      vi.spyOn(mediaRepo, 'deleteAll').mockRejectedValue(new Error('offline'));
      await expect(service.deleteSurvey(survey.id)).rejects.toThrow('offline');
      expect(await surveyRepo.findById(survey.id)).not.toBeNull();
    });
  });

  describe('updateSurvey deletion date', () => {
    it('can bring the deletion date forward but not push it back', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const sooner = new Date(survey.expiresAt!.getTime() - 86400000);
      await expect(service.updateSurvey(survey.id, { expiresAt: sooner })).resolves.toMatchObject({ expiresAt: sooner });
      const later = new Date(sooner.getTime() + 2 * 86400000);
      await expect(service.updateSurvey(survey.id, { expiresAt: later })).rejects.toThrow(ValidationError);
    });
  });

  describe('getSurveyContext', () => {
    it('returns full context with all child entities', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      await service.addLocation(survey.id, { name: 'A' });
      await service.addSurveyor(survey.id, { name: 'Alice' });

      const ctx = await service.getSurveyContext(survey.id);
      expect(ctx.survey.id).toBe(survey.id);
      expect(ctx.locations).toHaveLength(1);
      expect(ctx.surveyors).toHaveLength(1);
    });
  });

  describe('updateSurvey', () => {
    it('updates survey fields', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const updated = await service.updateSurvey(survey.id, { name: 'Bat Survey', postcode: 'SW1A 1AA' });
      expect(updated.name).toBe('Bat Survey');
      expect(updated.postcode).toBe('SW1A 1AA');
    });

    it('calls validator with merged context', async () => {
      const validate = vi.fn();
      const validator: SurveyValidator = { validate };
      const { service } = createService(validator);
      const survey = await service.createSurvey();
      await service.updateSurvey(survey.id, { name: 'New Name' });
      expect(validate).toHaveBeenCalledTimes(1);
      const [ctx, change] = validate.mock.calls[0];
      expect(ctx.survey.name).toBe('New Name');
      expect(change).toEqual({ type: 'survey', surveyId: survey.id, fields: ['name'] });
    });

    it('rejects if validator throws', async () => {
      const validator: SurveyValidator = {
        validate() { throw new ValidationError('bad'); },
      };
      const { service } = createService(validator);
      const survey = await service.createSurvey();
      await expect(service.updateSurvey(survey.id, { name: 'X' })).rejects.toThrow('bad');
    });
  });

  describe('photo metadata', () => {
    // A JPEG whose comment segment stands in for personal metadata (see image-metadata.test).
    const comment = [...'taken at 10 Downing St'].map((c) => c.charCodeAt(0));
    const photo = Uint8Array.from([
      0xff, 0xd8,
      0xff, 0xfe, 0, comment.length + 2, ...comment,
      0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0x12, 0x34, 0xff, 0xd9,
    ]);
    const uploaded = (spy: ReturnType<typeof vi.spyOn>) =>
      Buffer.from(spy.mock.calls[0][1] as Uint8Array).toString('latin1');

    it('strips it from location photos before they are uploaded', async () => {
      const { service, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North' });
      const upload = vi.spyOn(mediaRepo, 'upload');

      await service.setLocationImage(survey.id, loc.id, 'front.jpg', photo, 'frontView');

      expect(uploaded(upload)).not.toContain('Downing');
      upload.mockRestore();
    });

    it('strips it from the boundary image before it is uploaded, given an ArrayBuffer too', async () => {
      const { service, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const upload = vi.spyOn(mediaRepo, 'upload');

      await service.setBoundaryImage(survey.id, 'boundary.jpg', photo.slice().buffer);

      expect(uploaded(upload)).not.toContain('Downing');
      upload.mockRestore();
    });
  });

  describe('setBoundaryImage', () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);

    it('uploads the image and records a ready boundary on the survey', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();

      const updated = await service.setBoundaryImage(survey.id, 'boundary.png', bytes);

      expect(updated.boundary).toEqual({
        sourceRef: `surveys/${survey.id}/boundary/boundary.png`,
        renderRef: `surveys/${survey.id}/boundary/boundary.png`,
        status: 'ready',
        error: null,
      });
    });

    it('sanitizes an unsafe file name in the adapter, not the domain', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();

      const updated = await service.setBoundaryImage(survey.id, 'my boundary!.png', bytes);

      expect(updated.boundary?.sourceRef).toBe(`surveys/${survey.id}/boundary/my_boundary_.png`);
    });

    it('persists the boundary so it can be read back', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();

      await service.setBoundaryImage(survey.id, 'boundary.png', bytes);

      const ctx = await service.getSurveyContext(survey.id);
      expect(ctx.survey.boundary?.sourceRef).toBe(`surveys/${survey.id}/boundary/boundary.png`);
    });

    it('reports upload progress to the caller', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const fractions: number[] = [];

      await service.setBoundaryImage(survey.id, 'boundary.png', bytes, (f) => fractions.push(f));

      expect(fractions).toContain(1);
    });

    it('deletes the previous media group when replaced', async () => {
      const { service, mediaRepo } = createService();
      const survey = await service.createSurvey();

      await service.setBoundaryImage(survey.id, 'first.png', bytes);
      const firstRef = `surveys/${survey.id}/boundary/first.png`;

      await service.setBoundaryImage(survey.id, 'second.png', bytes);

      await expect(mediaRepo.getDownloadUrl(firstRef)).rejects.toThrow();
      const updated = await service.getSurvey(survey.id);
      expect(updated.boundary?.sourceRef).toBe(`surveys/${survey.id}/boundary/second.png`);
    });

    it('does not delete when re-uploading the same file name', async () => {
      const { service, mediaRepo } = createService();
      const survey = await service.createSurvey();

      await service.setBoundaryImage(survey.id, 'boundary.png', bytes);
      const ref = `surveys/${survey.id}/boundary/boundary.png`;
      await service.setBoundaryImage(survey.id, 'boundary.png', bytes);

      await expect(mediaRepo.getDownloadUrl(ref)).resolves.toMatch(/^data:image\/png;base64,/);
    });

    it('does not GC the previous boundary while the replacement is still processing', async () => {
      // Invariant: the live boundary is never deleted until its replacement
      // reaches `ready`. A server-deferred (PDF/HEIC) replacement resolves
      // `processing`, so the previous must stay live as the fallback.
      const { service, mediaRepo } = createServiceWithProcessingMedia();
      const survey = await service.createSurvey();

      await service.setBoundaryImage(survey.id, 'first.pdf', bytes);
      await service.setBoundaryImage(survey.id, 'second.pdf', bytes);

      expect(mediaRepo.deleted).toEqual([]);
    });

    it('points a PDF boundary render at the derived .png, keeping the source', async () => {
      const { service, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2]); // %PDF...

      const updated = await service.setBoundaryImage(survey.id, 'boundary.pdf', pdfBytes);

      expect(updated.boundary?.sourceRef).toBe(`surveys/${survey.id}/boundary/boundary.pdf`);
      expect(updated.boundary?.renderRef).toBe(`surveys/${survey.id}/boundary/boundary.png`);
      // The source PDF is retained (authoritative) for possible re-rasterization.
      const pdfUrl = await mediaRepo.getDownloadUrl(`surveys/${survey.id}/boundary/boundary.pdf`);
      expect(pdfUrl).toMatch(/^data:application\/pdf;base64,/);
    });
  });

  describe('setLocationImage', () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);

    it('uploads an equipment image and records it on the location', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      const updated = await service.setLocationImage(loc.surveyId, loc.id, 'gear.png', bytes, 'equipment');

      expect(updated.equipmentImage).toEqual({
        sourceRef: `surveys/${loc.surveyId}/locations/${loc.id}/equipment/gear.png`,
        renderRef: `surveys/${loc.surveyId}/locations/${loc.id}/equipment/gear.png`,
        status: 'ready',
        error: null,
      });
      expect(updated.frontViewImage).toBeNull();
    });

    it('uploads a front-view image under the frontView path', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      const updated = await service.setLocationImage(loc.surveyId, loc.id, 'front.png', bytes, 'frontView');

      expect(updated.frontViewImage).toEqual({
        sourceRef: `surveys/${loc.surveyId}/locations/${loc.id}/frontView/front.png`,
        renderRef: `surveys/${loc.surveyId}/locations/${loc.id}/frontView/front.png`,
        status: 'ready',
        error: null,
      });
      expect(updated.equipmentImage).toBeNull();
    });

    it('persists the image so it can be read back', async () => {
      const { service, locationRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.surveyId, loc.id, 'gear.png', bytes, 'equipment');

      const persisted = await locationRepo.findById(loc.surveyId, loc.id);
      expect(persisted?.equipmentImage?.sourceRef).toBe(`surveys/${loc.surveyId}/locations/${loc.id}/equipment/gear.png`);
    });

    it('reports upload progress to the caller', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });
      const fractions: number[] = [];

      await service.setLocationImage(loc.surveyId, loc.id, 'gear.png', bytes, 'equipment', (f) => fractions.push(f));

      expect(fractions).toContain(1);
    });

    it('deletes the previous equipment media when replaced', async () => {
      const { service, locationRepo, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.surveyId, loc.id, 'first.png', bytes, 'equipment');
      const firstRef = `surveys/${loc.surveyId}/locations/${loc.id}/equipment/first.png`;

      await service.setLocationImage(loc.surveyId, loc.id, 'second.png', bytes, 'equipment');

      await expect(mediaRepo.getDownloadUrl(firstRef)).rejects.toThrow();
      const updated = await locationRepo.findById(loc.surveyId, loc.id);
      expect(updated?.equipmentImage?.sourceRef).toBe(`surveys/${loc.surveyId}/locations/${loc.id}/equipment/second.png`);
    });

    it('does not delete when re-uploading the same file name', async () => {
      const { service, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.surveyId, loc.id, 'gear.png', bytes, 'equipment');
      const ref = `surveys/${loc.surveyId}/locations/${loc.id}/equipment/gear.png`;
      await service.setLocationImage(loc.surveyId, loc.id, 'gear.png', bytes, 'equipment');

      await expect(mediaRepo.getDownloadUrl(ref)).resolves.toMatch(/^data:image\/png;base64,/);
    });

    it('does not GC the previous equipment media while the replacement is still processing', async () => {
      // Same invariant as the boundary: a `processing` replacement must not
      // delete the still-live previous image.
      const { service, mediaRepo } = createServiceWithProcessingMedia();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.surveyId, loc.id, 'first.pdf', bytes, 'EQUIPMENT');
      await service.setLocationImage(loc.surveyId, loc.id, 'second.pdf', bytes, 'EQUIPMENT');

      expect(mediaRepo.deleted).toEqual([]);
    });

    it('does not touch the equipment image when replacing the front view', async () => {
      const { service, locationRepo, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.surveyId, loc.id, 'gear.png', bytes, 'equipment');
      const equipmentRef = `surveys/${loc.surveyId}/locations/${loc.id}/equipment/gear.png`;
      await service.setLocationImage(loc.surveyId, loc.id, 'front.png', bytes, 'frontView');

      await expect(mediaRepo.getDownloadUrl(equipmentRef)).resolves.toMatch(/^data:image\/png;base64,/);
      const updated = await locationRepo.findById(loc.surveyId, loc.id);
      expect(updated?.equipmentImage?.sourceRef).toBe(equipmentRef);
      expect(updated?.frontViewImage?.sourceRef).toBe(`surveys/${loc.surveyId}/locations/${loc.id}/frontView/front.png`);
    });
  });

  describe('getBoundaryImage', () => {
    it('reports none when no image is set', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      await expect(service.getBoundaryImage(survey.id)).resolves.toEqual({ status: 'none' });
    });

    it('reports ready with a renderable URL for an image upload', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      await service.setBoundaryImage(survey.id, 'boundary.png', new Uint8Array([1, 2, 3]));

      const result = await service.getBoundaryImage(survey.id);
      expect(result).toEqual({ status: 'ready', url: 'data:image/png;base64,AQID' });
    });

    it('reports ready with a displayable PNG URL for a PDF upload', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2]);
      await service.setBoundaryImage(survey.id, 'boundary.pdf', pdfBytes);

      const result = await service.getBoundaryImage(survey.id);
      expect(result.status).toBe('ready');
      if (result.status === 'ready') {
        expect(result.url).toMatch(/^data:image\/png;base64,/);
      }
    });

    it('reports processing when the render is not yet ready', async () => {
      const { service, surveyRepo } = createService();
      const survey = await service.createSurvey();
      await surveyRepo.update(survey.id, {
        boundary: { sourceRef: 'surveys/x/boundary/b.pdf', renderRef: null, status: 'processing' },
      });

      await expect(service.getBoundaryImage(survey.id)).resolves.toEqual({ status: 'processing' });
    });

    it('reports failed with the recorded error', async () => {
      const { service, surveyRepo } = createService();
      const survey = await service.createSurvey();
      await surveyRepo.update(survey.id, {
        boundary: { sourceRef: 'surveys/x/boundary/b.pdf', renderRef: null, status: 'failed', error: 'rasterize failed' },
      });

      await expect(service.getBoundaryImage(survey.id)).resolves.toEqual({
        status: 'failed',
        error: 'rasterize failed',
      });
    });
  });

  describe('completeSurvey', () => {
    it('completes when all surveyors are done', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const s1 = await service.addSurveyor(survey.id, { name: 'Alice' });
      const s2 = await service.addSurveyor(survey.id, { name: 'Bob' });
      await service.completeSurveyor(s1.surveyId, s1.id);
      await service.completeSurveyor(s2.surveyId, s2.id);
      const completed = await service.completeSurvey(survey.id);
      expect(completed.status).toBe('completed');
    });

    it('completes when there are no surveyors', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const completed = await service.completeSurvey(survey.id);
      expect(completed.status).toBe('completed');
    });

    it('throws if any surveyor is not done', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      await service.addSurveyor(survey.id, { name: 'Alice' });
      await expect(service.completeSurvey(survey.id)).rejects.toThrow(ValidationError);
    });
  });

  describe('addLocation', () => {
    it('creates a location on the survey', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });
      expect(loc.surveyId).toBe(survey.id);
      expect(loc.name).toBe('North Gate');
    });

    it('rolls back if validator rejects', async () => {
      const validator: SurveyValidator = {
        validate(_ctx: SurveyContext, change: SurveyChange) {
          if (change.type === 'location') throw new ValidationError('no locations');
        },
      };
      const { service, locationRepo } = createService(validator);
      const survey = await service.createSurvey();
      await expect(service.addLocation(survey.id, { name: 'X' })).rejects.toThrow('no locations');
      const locations = await locationRepo.findBySurveyId(survey.id);
      expect(locations).toHaveLength(0);
    });
  });

  describe('updateLocation', () => {
    it('updates location fields', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'Old' });
      const updated = await service.updateLocation(loc.surveyId, loc.id, { name: 'New' });
      expect(updated.name).toBe('New');
    });
  });

  describe('removeLocation', () => {
    it('deletes a location with no references', async () => {
      const { service, locationRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      await service.removeLocation(loc.surveyId, loc.id);
      expect(await locationRepo.findById(loc.surveyId, loc.id)).toBeNull();
    });

    it('throws if observations reference the location', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const surveyor = await service.addSurveyor(survey.id, {});
      await service.addObservation({ surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id });
      await expect(service.removeLocation(loc.surveyId, loc.id)).rejects.toThrow(ValidationError);
    });

    it('throws if a surveyor is assigned to the location', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      await service.addSurveyor(survey.id, { locationId: loc.id });
      await expect(service.removeLocation(loc.surveyId, loc.id)).rejects.toThrow(ValidationError);
    });
  });

  describe('addSurveyor', () => {
    it('creates a surveyor on the survey', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const surveyor = await service.addSurveyor(survey.id, { name: 'Alice', isLead: true });
      expect(surveyor.surveyId).toBe(survey.id);
      expect(surveyor.name).toBe('Alice');
      expect(surveyor.isLead).toBe(true);
      expect(surveyor.status).toBe('pending');
    });
  });

  describe('updateSurveyor', () => {
    it('updates surveyor fields', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const surveyor = await service.addSurveyor(survey.id, { name: 'Old' });
      const updated = await service.updateSurveyor(surveyor.surveyId, surveyor.id, { name: 'New', locationId: 'loc-1' });
      expect(updated.name).toBe('New');
      expect(updated.locationId).toBe('loc-1');
    });
  });

  describe('completeSurveyor', () => {
    it('sets surveyor status to done', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const surveyor = await service.addSurveyor(survey.id, { name: 'Alice' });
      const completed = await service.completeSurveyor(surveyor.surveyId, surveyor.id);
      expect(completed.status).toBe('done');
    });
  });

  describe('ensureLeadSurveyor', () => {
    it('creates an unnamed lead when the survey has no surveyors', async () => {
      const { service, surveyorRepo } = createService();
      const survey = await service.createSurvey();
      const lead = await service.ensureLeadSurveyor(survey.id);
      expect(lead).toMatchObject({ isLead: true, name: '' });
      expect(await surveyorRepo.findBySurveyId(survey.id)).toHaveLength(1);
    });

    it('returns the existing lead instead of creating another', async () => {
      const { service, surveyorRepo } = createService();
      const survey = await service.createSurvey();
      const existing = await service.addSurveyor(survey.id, { name: 'Ada', isLead: true });
      expect((await service.ensureLeadSurveyor(survey.id))?.id).toBe(existing.id);
      expect(await surveyorRepo.findBySurveyId(survey.id)).toHaveLength(1);
    });

    it('does not create a lead when only other surveyors exist', async () => {
      const { service, surveyorRepo } = createService();
      const survey = await service.createSurvey();
      await service.addSurveyor(survey.id, { name: 'Bob', isLead: false });
      expect(await service.ensureLeadSurveyor(survey.id)).toBeNull();
      expect(await surveyorRepo.findBySurveyId(survey.id)).toHaveLength(1);
    });

    it('creates a single lead when called concurrently', async () => {
      const { service, surveyorRepo } = createService();
      const survey = await service.createSurvey();
      const [a, b] = await Promise.all([
        service.ensureLeadSurveyor(survey.id),
        service.ensureLeadSurveyor(survey.id),
      ]);
      expect(a?.id).toBe(b?.id);
      expect(await surveyorRepo.findBySurveyId(survey.id)).toHaveLength(1);
    });
  });

  describe('removeSurveyor', () => {
    it('deletes a surveyor with no observations', async () => {
      const { service, surveyorRepo } = createService();
      const survey = await service.createSurvey();
      const surveyor = await service.addSurveyor(survey.id, {});
      await service.removeSurveyor(surveyor.surveyId, surveyor.id);
      expect(await surveyorRepo.findById(surveyor.surveyId, surveyor.id)).toBeNull();
    });

    it('anonymises a surveyor who has observations, keeping the observations', async () => {
      const { service, surveyorRepo, observationRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const surveyor = await service.addSurveyor(survey.id, { name: 'Alice' });
      const obs = await service.addObservation({ surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id });
      await service.removeSurveyor(surveyor.surveyId, surveyor.id);
      const kept = await surveyorRepo.findById(survey.id, surveyor.id);
      expect(kept?.name).toBeNull();
      expect(kept?.data.removedAt).toEqual(expect.any(String));
      expect(await observationRepo.findById(survey.id, obs.id)).not.toBeNull();
    });

    it('says whether the surveyor was deleted or anonymised', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const kept = await service.addSurveyor(survey.id, { name: 'Alice' });
      const gone = await service.addSurveyor(survey.id, { name: 'Bob' });
      await service.addObservation({ surveyId: survey.id, locationId: loc.id, surveyorId: kept.id });
      expect(await service.removeSurveyor(survey.id, kept.id)).toBe('anonymised');
      expect(await service.removeSurveyor(survey.id, gone.id)).toBe('deleted');
    });

    it('keeps an anonymised surveyor out of the active surveyors, but lists them as removed', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const alice = await service.addSurveyor(survey.id, { name: 'Alice', locationId: loc.id });
      const bob = await service.addSurveyor(survey.id, { name: 'Bob' });
      await service.addObservation({ surveyId: survey.id, locationId: loc.id, surveyorId: alice.id });
      await service.removeSurveyor(survey.id, alice.id);

      const ctx = await service.getSurveyContext(survey.id);
      expect(ctx.surveyors.map(s => s.id)).toEqual([bob.id]);
      expect(ctx.removedSurveyors?.map(s => s.id)).toEqual([alice.id]);
      expect(ctx.observations).toHaveLength(1);
      expect(ctx.locations.map(l => l.id)).toContain(loc.id);
    });

    it('filters removed surveyors from live context updates too', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const alice = await service.addSurveyor(survey.id, { name: 'Alice' });
      await service.addObservation({ surveyId: survey.id, locationId: loc.id, surveyorId: alice.id });
      await service.removeSurveyor(survey.id, alice.id);

      const seen: string[][] = [];
      const unsubscribe = service.subscribeSurveyContext(survey.id, ctx => seen.push(ctx.surveyors.map(s => s.id)));
      await new Promise(r => setTimeout(r, 0));
      unsubscribe();
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every(ids => !ids.includes(alice.id))).toBe(true);
    });

    it('lets a survey complete when a removed surveyor never finished', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const alice = await service.addSurveyor(survey.id, { name: 'Alice' });
      const bob = await service.addSurveyor(survey.id, { name: 'Bob' });
      await service.addObservation({ surveyId: survey.id, locationId: loc.id, surveyorId: alice.id });
      await service.removeSurveyor(survey.id, alice.id);
      await service.updateSurveyor(survey.id, bob.id, { status: 'done' });

      const completed = await service.completeSurvey(survey.id);
      expect(completed.status).toBe('completed');
    });
  });

  describe('addObservation', () => {
    it('creates an observation', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const surveyor = await service.addSurveyor(survey.id, {});
      const obs = await service.addObservation({
        surveyId: survey.id,
        locationId: loc.id,
        surveyorId: surveyor.id,
        species: 'Common Pipistrelle',
        seenCount: 3,
        heardCount: 5,
      });
      expect(obs.species).toBe('Common Pipistrelle');
      expect(obs.seenCount).toBe(3);
      expect(obs.heardCount).toBe(5);
    });
  });

  describe('updateObservation', () => {
    it('updates observation fields', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const surveyor = await service.addSurveyor(survey.id, {});
      const obs = await service.addObservation({
        surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id,
      });
      const updated = await service.updateObservation(obs.surveyId, obs.id, {
        seenCount: 5,
        lastSeenAt: new Date('2026-06-15T22:31:00Z'),
        flightPaths: [{ id: 'fp-1', surface: 'frontView', points: [{ x: 0, y: 0 }, { x: 10, y: 20 }] }],
      });
      expect(updated.seenCount).toBe(5);
      expect(updated.flightPaths).toHaveLength(1);
      expect(updated.flightPaths[0].surface).toBe('frontView');
    });

    it('calls validator with merged observation in context', async () => {
      const validate = vi.fn();
      const validator: SurveyValidator = { validate };
      const { service } = createService(validator);
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const surveyor = await service.addSurveyor(survey.id, {});
      const obs = await service.addObservation({
        surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id, seenCount: 1,
      });
      validate.mockClear();
      await service.updateObservation(obs.surveyId, obs.id, { seenCount: 10 });
      expect(validate).toHaveBeenCalledTimes(1);
      const [ctx, change] = validate.mock.calls[0];
      const updatedObs = ctx.observations.find((o: { id: string }) => o.id === obs.id);
      expect(updatedObs.seenCount).toBe(10);
      expect(change).toEqual({ type: 'observation', observationId: obs.id, fields: ['seenCount'] });
    });

    it('reuses a flight path by copying it, leaving the original observation untouched', async () => {
      const { service, observationRepo } = createService(new FieldValidator());
      const { source, other } = await twoObservationsWithSourcePath(service);
      const copy = { ...source.flightPaths[0] };
      await service.updateObservation(other.surveyId, other.id, { flightPaths: [copy] });

      expect((await observationRepo.findById(other.surveyId, other.id))!.flightPaths).toEqual([copy]);
      expect((await observationRepo.findById(source.surveyId, source.id))!.flightPaths).toEqual(source.flightPaths);
    });

    it('rejects two different flight paths on the same image', async () => {
      const { service } = createService(new FieldValidator());
      const { other } = await twoObservationsWithSourcePath(service);
      await expect(service.updateObservation(other.surveyId, other.id, {
        flightPaths: [
          { id: 's1', surface: 'boundary', points: [], pathKey: 'k1', label: 'A' },
          { id: 's2', surface: 'boundary', points: [], pathKey: 'k2', label: 'B' },
        ],
      })).rejects.toThrow(ValidationError);
    });

    it('does not re-check flight paths on unrelated updates', async () => {
      const { service, observationRepo } = createService(new FieldValidator());
      const { other } = await twoObservationsWithSourcePath(service);
      // Pre-existing inconsistent strokes must not block e.g. a count increment.
      await observationRepo.update(other.surveyId, other.id, {
        flightPaths: [
          { id: 's1', surface: 'boundary', points: [], pathKey: 'k1' },
          { id: 's2', surface: 'boundary', points: [], pathKey: 'k2' },
        ],
      });
      await expect(service.updateObservation(other.surveyId, other.id, { heardCount: 1 })).resolves.toMatchObject({ heardCount: 1 });
    });
  });

  async function twoObservationsWithSourcePath(service: SurveyService) {
    const survey = await service.createSurvey();
    const loc = await service.addLocation(survey.id, {});
    const surveyor = await service.addSurveyor(survey.id, {});
    const source = await service.addObservation({
      surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id,
      flightPaths: [{ id: 'fp-1', surface: 'boundary', points: [{ x: 0, y: 0 }], pathKey: 'fp-1', label: 'A' }],
    });
    const other = await service.addObservation({
      surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id,
    });
    return { survey, loc, surveyor, source, other };
  }

  describe('removeObservation', () => {
    it('deletes an observation', async () => {
      const { service, observationRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const surveyor = await service.addSurveyor(survey.id, {});
      const obs = await service.addObservation({
        surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id,
      });
      await service.removeObservation(obs.surveyId, obs.id);
      expect(await observationRepo.findById(obs.surveyId, obs.id)).toBeNull();
    });

    it('leaves copies of a reused flight path intact when the first holder is deleted', async () => {
      const { service, observationRepo } = createService();
      const { source, other } = await twoObservationsWithSourcePath(service);
      await service.updateObservation(other.surveyId, other.id, { flightPaths: [{ ...source.flightPaths[0] }] });
      const update = vi.spyOn(observationRepo, 'update');

      await service.removeObservation(source.surveyId, source.id);

      expect(update).not.toHaveBeenCalled();
      expect((await observationRepo.findById(other.surveyId, other.id))!.flightPaths).toEqual(source.flightPaths);
    });

    it('ignores an unknown observation', async () => {
      const { service } = createService();
      await expect(service.removeObservation('bift', 'missing')).resolves.toBeUndefined();
    });
  });
});
