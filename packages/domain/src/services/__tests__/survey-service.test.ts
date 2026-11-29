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
} from '@bapp/repository';

function createService(validator?: SurveyValidator) {
  const locationRepo = new InMemoryLocationRepository();
  const surveyorRepo = new InMemorySurveyorRepository();
  const observationRepo = new InMemoryObservationRepository();
  const mediaRepo = new InMemoryMediaRepository();
  const surveyRepo = new InMemorySurveyRepository(locationRepo, surveyorRepo, observationRepo);
  const service = new SurveyService(
    surveyRepo, locationRepo, surveyorRepo, observationRepo, mediaRepo,
    validator ?? new NoOpValidator(),
  );
  return { service, surveyRepo, locationRepo, surveyorRepo, observationRepo, mediaRepo };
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
  async delete(reference: string): Promise<void> {
    this.deleted.push(reference);
  }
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
    new NoOpValidator(),
  );
  return { service, mediaRepo };
}

describe('SurveyService', () => {
  describe('createSurvey', () => {
    it('creates a draft survey with codes', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      expect(survey.id).toBeDefined();
      expect(survey.adminCode).toBeDefined();
      expect(survey.surveyorCode).toBeDefined();
      expect(survey.status).toBe('draft');
    });

    it('generates unique codes per survey', async () => {
      const { service } = createService();
      const s1 = await service.createSurvey();
      const s2 = await service.createSurvey();
      expect(s1.adminCode).not.toBe(s2.adminCode);
      expect(s1.surveyorCode).not.toBe(s2.surveyorCode);
    });

    it("still creates a survey when the uniqueness check can't reach the backend", async () => {
      const { service, surveyRepo } = createService();
      const offline = new Error('offline');
      vi.spyOn(surveyRepo, 'findByAdminCode').mockRejectedValue(offline);
      vi.spyOn(surveyRepo, 'findBySurveyorCode').mockRejectedValue(offline);
      const survey = await service.createSurvey();
      expect(survey.adminCode).toMatch(/^[a-z0-9]{6}$/);
      expect(survey.surveyorCode).toMatch(/^[a-z0-9]{6}$/);
    });
  });

  describe('resumeSurvey', () => {
    it('returns full context by admin code', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const ctx = await service.resumeSurvey(survey.adminCode);
      expect(ctx.survey.id).toBe(survey.id);
      expect(ctx.locations).toEqual([]);
      expect(ctx.surveyors).toEqual([]);
      expect(ctx.observations).toEqual([]);
    });

    it('accepts admin code with surrounding whitespace and mixed case', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const codeWithWhitespaceAndCase = `  ${survey.adminCode.toUpperCase()}  `;

      const ctx = await service.resumeSurvey(codeWithWhitespaceAndCase);
      expect(ctx.survey.id).toBe(survey.id);
    });

    it('throws for unknown admin code', async () => {
      const { service } = createService();
      await expect(service.resumeSurvey('badcode')).rejects.toThrow();
    });
  });

  describe('joinSurvey', () => {
    it('returns full context by surveyor code', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const ctx = await service.joinSurvey(survey.surveyorCode);
      expect(ctx.survey.id).toBe(survey.id);
    });

    it('accepts surveyor code with surrounding whitespace and mixed case', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const codeWithWhitespaceAndCase = `  ${survey.surveyorCode.toUpperCase()}  `;

      const ctx = await service.joinSurvey(codeWithWhitespaceAndCase);
      expect(ctx.survey.id).toBe(survey.id);
    });

    it('throws for unknown surveyor code', async () => {
      const { service } = createService();
      await expect(service.joinSurvey('badcode')).rejects.toThrow();
    });

    it('passes a connection failure through rather than reporting "not found"', async () => {
      const { service, surveyRepo } = createService();
      const offline = new Error('offline');
      vi.spyOn(surveyRepo, 'findBySurveyorCode').mockRejectedValue(offline);
      await expect(service.joinSurvey('abc123')).rejects.toBe(offline);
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

      const updated = await service.setLocationImage(loc.id, 'gear.png', bytes, 'equipment');

      expect(updated.equipmentImage).toEqual({
        sourceRef: `locations/${loc.id}/equipment/gear.png`,
        renderRef: `locations/${loc.id}/equipment/gear.png`,
        status: 'ready',
        error: null,
      });
      expect(updated.frontViewImage).toBeNull();
    });

    it('uploads a front-view image under the frontView path', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      const updated = await service.setLocationImage(loc.id, 'front.png', bytes, 'frontView');

      expect(updated.frontViewImage).toEqual({
        sourceRef: `locations/${loc.id}/frontView/front.png`,
        renderRef: `locations/${loc.id}/frontView/front.png`,
        status: 'ready',
        error: null,
      });
      expect(updated.equipmentImage).toBeNull();
    });

    it('persists the image so it can be read back', async () => {
      const { service, locationRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.id, 'gear.png', bytes, 'equipment');

      const persisted = await locationRepo.findById(loc.id);
      expect(persisted?.equipmentImage?.sourceRef).toBe(`locations/${loc.id}/equipment/gear.png`);
    });

    it('reports upload progress to the caller', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });
      const fractions: number[] = [];

      await service.setLocationImage(loc.id, 'gear.png', bytes, 'equipment', (f) => fractions.push(f));

      expect(fractions).toContain(1);
    });

    it('deletes the previous equipment media when replaced', async () => {
      const { service, locationRepo, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.id, 'first.png', bytes, 'equipment');
      const firstRef = `locations/${loc.id}/equipment/first.png`;

      await service.setLocationImage(loc.id, 'second.png', bytes, 'equipment');

      await expect(mediaRepo.getDownloadUrl(firstRef)).rejects.toThrow();
      const updated = await locationRepo.findById(loc.id);
      expect(updated?.equipmentImage?.sourceRef).toBe(`locations/${loc.id}/equipment/second.png`);
    });

    it('does not delete when re-uploading the same file name', async () => {
      const { service, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.id, 'gear.png', bytes, 'equipment');
      const ref = `locations/${loc.id}/equipment/gear.png`;
      await service.setLocationImage(loc.id, 'gear.png', bytes, 'equipment');

      await expect(mediaRepo.getDownloadUrl(ref)).resolves.toMatch(/^data:image\/png;base64,/);
    });

    it('does not GC the previous equipment media while the replacement is still processing', async () => {
      // Same invariant as the boundary: a `processing` replacement must not
      // delete the still-live previous image.
      const { service, mediaRepo } = createServiceWithProcessingMedia();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.id, 'first.pdf', bytes, 'EQUIPMENT');
      await service.setLocationImage(loc.id, 'second.pdf', bytes, 'EQUIPMENT');

      expect(mediaRepo.deleted).toEqual([]);
    });

    it('does not touch the equipment image when replacing the front view', async () => {
      const { service, locationRepo, mediaRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, { name: 'North Gate' });

      await service.setLocationImage(loc.id, 'gear.png', bytes, 'equipment');
      const equipmentRef = `locations/${loc.id}/equipment/gear.png`;
      await service.setLocationImage(loc.id, 'front.png', bytes, 'frontView');

      await expect(mediaRepo.getDownloadUrl(equipmentRef)).resolves.toMatch(/^data:image\/png;base64,/);
      const updated = await locationRepo.findById(loc.id);
      expect(updated?.equipmentImage?.sourceRef).toBe(equipmentRef);
      expect(updated?.frontViewImage?.sourceRef).toBe(`locations/${loc.id}/frontView/front.png`);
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
      await service.completeSurveyor(s1.id);
      await service.completeSurveyor(s2.id);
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
      const updated = await service.updateLocation(loc.id, { name: 'New' });
      expect(updated.name).toBe('New');
    });
  });

  describe('removeLocation', () => {
    it('deletes a location with no references', async () => {
      const { service, locationRepo } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      await service.removeLocation(loc.id);
      expect(await locationRepo.findById(loc.id)).toBeNull();
    });

    it('throws if observations reference the location', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const surveyor = await service.addSurveyor(survey.id, {});
      await service.addObservation({ surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id });
      await expect(service.removeLocation(loc.id)).rejects.toThrow(ValidationError);
    });

    it('throws if a surveyor is assigned to the location', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      await service.addSurveyor(survey.id, { locationId: loc.id });
      await expect(service.removeLocation(loc.id)).rejects.toThrow(ValidationError);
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
      const updated = await service.updateSurveyor(surveyor.id, { name: 'New', locationId: 'loc-1' });
      expect(updated.name).toBe('New');
      expect(updated.locationId).toBe('loc-1');
    });
  });

  describe('completeSurveyor', () => {
    it('sets surveyor status to done', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const surveyor = await service.addSurveyor(survey.id, { name: 'Alice' });
      const completed = await service.completeSurveyor(surveyor.id);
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
      await service.removeSurveyor(surveyor.id);
      expect(await surveyorRepo.findById(surveyor.id)).toBeNull();
    });

    it('throws if observations reference the surveyor', async () => {
      const { service } = createService();
      const survey = await service.createSurvey();
      const loc = await service.addLocation(survey.id, {});
      const surveyor = await service.addSurveyor(survey.id, {});
      await service.addObservation({ surveyId: survey.id, locationId: loc.id, surveyorId: surveyor.id });
      await expect(service.removeSurveyor(surveyor.id)).rejects.toThrow(ValidationError);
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
      const updated = await service.updateObservation(obs.id, {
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
      await service.updateObservation(obs.id, { seenCount: 10 });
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
      await service.updateObservation(other.id, { flightPaths: [copy] });

      expect((await observationRepo.findById(other.id))!.flightPaths).toEqual([copy]);
      expect((await observationRepo.findById(source.id))!.flightPaths).toEqual(source.flightPaths);
    });

    it('rejects two different flight paths on the same image', async () => {
      const { service } = createService(new FieldValidator());
      const { other } = await twoObservationsWithSourcePath(service);
      await expect(service.updateObservation(other.id, {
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
      await observationRepo.update(other.id, {
        flightPaths: [
          { id: 's1', surface: 'boundary', points: [], pathKey: 'k1' },
          { id: 's2', surface: 'boundary', points: [], pathKey: 'k2' },
        ],
      });
      await expect(service.updateObservation(other.id, { heardCount: 1 })).resolves.toMatchObject({ heardCount: 1 });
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
      await service.removeObservation(obs.id);
      expect(await observationRepo.findById(obs.id)).toBeNull();
    });

    it('leaves copies of a reused flight path intact when the first holder is deleted', async () => {
      const { service, observationRepo } = createService();
      const { source, other } = await twoObservationsWithSourcePath(service);
      await service.updateObservation(other.id, { flightPaths: [{ ...source.flightPaths[0] }] });
      const update = vi.spyOn(observationRepo, 'update');

      await service.removeObservation(source.id);

      expect(update).not.toHaveBeenCalled();
      expect((await observationRepo.findById(other.id))!.flightPaths).toEqual(source.flightPaths);
    });

    it('ignores an unknown observation', async () => {
      const { service } = createService();
      await expect(service.removeObservation('missing')).resolves.toBeUndefined();
    });
  });
});
