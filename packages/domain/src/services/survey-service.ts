import type { CreateSurveyInput, Survey, UpdateSurveyInput } from '../models/survey';
import type { LocationImageType, MediaAsset } from '../models/media';
import type { Location, CreateLocationInput, UpdateLocationInput } from '../models/location';
import type { Surveyor, CreateSurveyorInput, UpdateSurveyorInput } from '../models/surveyor';
import type { Observation, CreateObservationInput, UpdateObservationInput } from '../models/observation';
import { separateRemovedSurveyors, type SurveyContext } from '../survey-context';
import type { SurveyRepository, Unsubscribe } from '../repositories/survey-repository';
import type { LocationRepository } from '../repositories/location-repository';
import type { SurveyorRepository } from '../repositories/surveyor-repository';
import type { ObservationRepository } from '../repositories/observation-repository';
import type { MediaRepository } from '../repositories/media-repository';
import type { SurveyValidator, SurveyChange } from '../validation';
import { ValidationError } from '../validation-error';
import { SurveyNotFoundError } from '../survey-not-found-error';
import { generateSurveyCode, normalizeSurveyCode, randomHex } from '../codes';
import {
  CURRENT_TERMS_VERSION,
  InMemoryCodeDirectory,
  NotSignedInError,
  retentionDeadline,
  type CodeDirectory,
  type MembershipGateway,
  type SurveyCodes,
  type MemberRemoval,
  type SurveyRole,
} from '../membership';
import { stripImageMetadata } from '../image-metadata';

/** Photos are uploaded without their location, device and other metadata. */
function withoutPhotoMetadata(data: ArrayBuffer | Uint8Array): Uint8Array {
  return stripImageMetadata(data instanceof Uint8Array ? data : new Uint8Array(data));
}

/** How long to wait for a first-launch sign-in before giving up. */
const SIGN_IN_WAIT_MS = 5_000;

/**
 * Status-bearing result of resolving an image. Lets the UI show the
 * right state (nothing / spinner / retry / the image) instead of treating a
 * not-yet-rendered image as an error.
 */
export type ImageResult =
  | { status: 'none' }
  | { status: 'processing' }
  | { status: 'failed'; error: string | null }
  | { status: 'ready'; url: string };

/** What the admin enters for a new visit. Everything else is copied or left blank. */
export type VisitDetails = Pick<
  UpdateSurveyInput,
  'name' | 'postcode' | 'sitePin' | 'date' | 'sunsetTime' | 'startTime' | 'endTime'
>;

export interface AddedVisit {
  survey: Survey;
  /** False when the earlier visit's boundary wasn't available, so the admin has to upload it. */
  boundaryCopied: boolean;
}

const newProjectId = () => randomHex(16);

export class SurveyService {
  private readonly leadCreations = new Map<string, Promise<Surveyor | null>>();

  constructor(
    private readonly surveyRepository: SurveyRepository,
    private readonly locationRepository: LocationRepository,
    private readonly surveyorRepository: SurveyorRepository,
    private readonly observationRepository: ObservationRepository,
    private readonly mediaRepository: MediaRepository,
    private readonly validator: SurveyValidator,
    private readonly membership: MembershipGateway,
    private readonly codeDirectory: CodeDirectory = new InMemoryCodeDirectory(),
    private readonly clock: () => Date = () => new Date(),
  ) { }

  /** Surveys this device deleted, so their disappearance isn't reported as lost access. */
  private readonly deletedHere = new Set<string>();

  // --- Entry points ---

  /**
   * Create a survey with this device as its admin. Works offline (after the
   * device's first sign-in). The survey is deleted automatically after the
   * retention period; `termsVersion` records which terms the admin accepted.
   */
  async createSurvey({ termsVersion = CURRENT_TERMS_VERSION }: { termsVersion?: string } = {}): Promise<Survey> {
    await this.requireUid();
    return this.createWithCodes({ projectId: newProjectId(), termsVersion });
  }

  /**
   * Create another visit to a survey's site, with its own codes. The boundary and
   * surveyor positions are copied as a starting point; names never are, because
   * the team can change between visits. Every copy is a new document, so the two
   * visits can't affect each other. Admins only; works offline.
   */
  async addVisit(
    sourceSurveyId: string,
    details: VisitDetails,
    { termsVersion = CURRENT_TERMS_VERSION }: { termsVersion?: string } = {},
  ): Promise<AddedVisit> {
    await this.requireUid();
    const source = await this.getSurveyContext(sourceSurveyId);
    if (!this.isAdmin(source.survey)) throw new ValidationError('Only an admin can add a visit');
    const { expiresAt, boundary } = source.survey;
    if (expiresAt && expiresAt.getTime() <= this.clock().getTime()) {
      throw new ValidationError('This survey\'s deletion date has passed. Begin a new survey instead');
    }
    this.validator.validate(
      { ...source, survey: { ...source.survey, ...details } },
      { type: 'survey', surveyId: sourceSurveyId, fields: Object.keys(details) },
    );

    let { projectId } = source.survey;
    if (!projectId) {
      projectId = newProjectId();
      await this.updateSurvey(sourceSurveyId, { projectId });
    }

    // Read before creating, so a slow download can't leave a half-made visit.
    const image = await this.readImage(boundary);
    const survey = await this.createWithCodes({
      ...details,
      projectId,
      termsVersion,
      ...(expiresAt ? { expiresAt } : {}),
    });
    const boundaryCopied = !!image && await this.setBoundaryImage(survey.id, image.fileName, image.bytes)
      .then(() => true, () => false);

    // Positions mean nothing without the image they were placed on.
    const surveyors = boundaryCopied ? source.surveyors : [];
    if (!surveyors.some((s) => s.isLead)) await this.addSurveyor(survey.id, { name: '', isLead: true });
    for (const { locationId, isLead } of surveyors) {
      const boundaryPosition = source.locations.find((l) => l.id === locationId)?.boundaryPosition;
      const location = boundaryPosition ? await this.addLocation(survey.id, { boundaryPosition: { ...boundaryPosition } }) : null;
      await this.addSurveyor(survey.id, { name: '', isLead, locationId: location?.id ?? null });
    }
    return { survey: await this.getSurvey(survey.id), boundaryCopied };
  }

  /** Continue a survey as its admin, with the admin code. */
  async resumeSurvey(adminCode: string): Promise<SurveyContext> {
    return this.enterWithCode(adminCode, 'admin');
  }

  /** Join a survey as a surveyor, with the surveyor code. */
  async joinSurvey(surveyorCode: string): Promise<SurveyContext> {
    return this.enterWithCode(surveyorCode, 'surveyor');
  }

  /**
   * Make this device a member of a survey it used under 1.0, which had no
   * membership, by joining with the code 1.0 kept on the survey. Run while the
   * adoption rules are live, so existing users keep their surveys after the
   * switch-over. Resolves whether the device is now in; never throws.
   */
  async adoptSurvey(surveyId: string, role: SurveyRole): Promise<boolean> {
    try {
      const uid = this.membership.currentUid();
      if (!uid) return false;
      const known = await this.surveyRepository.findById(surveyId).catch(() => null);
      if (known && known.memberUids.includes(uid) && (role !== 'admin' || known.adminUids.includes(uid))) return true;
      const code = await this.membership.legacyCode(surveyId, role);
      if (!code) return false;
      await this.membership.join(surveyId, code, role);
      await this.codeDirectory.put(code, { surveyId, role });
      return true;
    } catch {
      return false;
    }
  }

  /** This device's identity, or null before its first sign-in. */
  currentUid(): string | null {
    return this.membership.currentUid();
  }

  /** Whether this device is an admin of the survey. */
  isAdmin(survey: Survey): boolean {
    const uid = this.membership.currentUid();
    return !!uid && survey.adminUids.includes(uid);
  }

  /** The survey's codes. Admins only; rejects for anyone else. */
  async getCodes(surveyId: string): Promise<SurveyCodes> {
    if (!this.isAdmin(await this.getSurvey(surveyId))) throw new ValidationError('Only an admin can see the codes');
    const codes = await this.surveyRepository.getCodes(surveyId);
    if (!codes) throw new Error(`No codes available for survey ${surveyId}`);
    return codes;
  }

  /**
   * Issue new codes, and remove the given devices. The old codes stop working;
   * devices that aren't removed keep access. Admins only.
   */
  async replaceCodes(surveyId: string, { removeUids = [] }: { removeUids?: string[] } = {}): Promise<SurveyCodes> {
    return this.rotateCodes(surveyId, { uids: removeUids });
  }

  /** Remove every other device from the survey and issue new codes. Admins only. */
  async signOutOtherDevices(surveyId: string): Promise<SurveyCodes> {
    const uid = await this.requireUid();
    return this.rotateCodes(surveyId, { allExcept: uid });
  }

  private async rotateCodes(surveyId: string, remove: MemberRemoval): Promise<SurveyCodes> {
    const previous = await this.getCodes(surveyId);
    const next = await this.generateCodes();
    await this.membership.replaceCodes(surveyId, previous, next, remove);
    await this.codeDirectory.forgetSurvey(surveyId);
    await this.codeDirectory.put(next.adminCode, { surveyId, role: 'admin' });
    await this.codeDirectory.put(next.surveyorCode, { surveyId, role: 'surveyor' });
    return next;
  }

  /**
   * Delete the survey for everyone: its media first (Storage checks membership
   * against the survey document), then its documents. Needs a connection; if it
   * fails part-way it can be run again, and automatic deletion removes the rest.
   */
  async deleteSurvey(surveyId: string): Promise<void> {
    const context = await this.surveyRepository.getSurveyContext(surveyId);
    if (!this.isAdmin(context.survey)) throw new ValidationError('Only an admin can delete a survey');
    this.deletedHere.add(surveyId);
    await this.mediaRepository.deleteAll(`surveys/${surveyId}/`);
    // Media uploaded before survey-scoped paths existed lives elsewhere.
    for (const ref of mediaRefs(context)) {
      if (!ref.startsWith(`surveys/${surveyId}/`)) await this.mediaRepository.delete(ref);
    }
    await this.surveyRepository.delete(surveyId);
    await this.codeDirectory.forgetSurvey(surveyId);
    await this.mediaRepository.clearCache(surveyId).catch(() => {});
  }

  // --- Survey ---

  async getSurveyContext(surveyId: string): Promise<SurveyContext> {
    return separateRemovedSurveyors(await this.surveyRepository.getSurveyContext(surveyId));
  }

  /**
   * Live counterpart to `getSurveyContext`: pushes a fresh `SurveyContext` to the
   * callback whenever the survey or any of its children change. Thin passthrough
   * to the repository, which owns the subscription mechanics.
   */
  subscribeSurveyContext(
    surveyId: string,
    callback: (context: SurveyContext) => void,
    onLost?: () => void,
  ): Unsubscribe {
    return this.surveyRepository.subscribeSurveyContext(
      surveyId,
      (context) => callback(separateRemovedSurveyors(context)),
      // The device that deleted the survey already knows.
      onLost && (() => { if (!this.deletedHere.has(surveyId)) onLost(); }),
    );
  }

  /** Drop what this device keeps for a survey it can no longer reach. */
  async forgetSurvey(surveyId: string): Promise<void> {
    await this.codeDirectory.forgetSurvey(surveyId);
    await this.mediaRepository.clearCache(surveyId).catch(() => {});
  }

  /**
   * Warm the local media cache for a whole context up front (fire-and-forget) so
   * images render instantly and offline once the surveyor navigates to them. Only
   * `ready` assets with a real `renderRef` are worth fetching; others have nothing
   * displayable yet. Failures are swallowed — this is a best-effort prefetch, not
   * a load-bearing read (that is `getBoundaryImage`/`getLocationImage`).
   */
  prefetchMedia(context: SurveyContext): void {
    const assets: (MediaAsset | null | undefined)[] = [
      context.survey.boundary,
      ...context.locations.flatMap((l) => [l.frontViewImage, l.equipmentImage]),
    ];
    for (const asset of assets) {
      if (asset && asset.status === 'ready' && asset.renderRef) {
        void this.mediaRepository.getDownloadUrl(asset.renderRef).catch(() => {});
      }
    }
  }

  /**
   * Single-document read. Prefer this over `getSurveyContext` when you only need
   * the survey (e.g. to read boundary state) — it avoids fetching every
   * location, surveyor, and observation.
   */
  async getSurvey(surveyId: string): Promise<Survey> {
    const survey = await this.surveyRepository.findById(surveyId);
    if (!survey) throw new Error(`Survey ${surveyId} not found`);
    return survey;
  }

  async updateSurvey(surveyId: string, input: UpdateSurveyInput): Promise<Survey> {
    if (input.expiresAt) {
      const { expiresAt } = await this.getSurvey(surveyId);
      if (expiresAt && input.expiresAt.getTime() > expiresAt.getTime()) {
        throw new ValidationError('A survey\'s deletion date can be brought forward, not pushed back');
      }
    }
    await this.withContext(surveyId, { type: 'survey', surveyId, fields: Object.keys(input) }, (ctx) => {
      ctx.survey = { ...ctx.survey, ...input };
    });
    return this.surveyRepository.update(surveyId, input);
  }

  async completeSurvey(surveyId: string): Promise<Survey> {
    // Removed surveyors can't finish, so they don't hold the survey open.
    const ctx = await this.getSurveyContext(surveyId);
    const notDone = ctx.surveyors.filter(s => s.status !== 'done');
    if (notDone.length > 0) {
      throw new ValidationError(
        `Cannot complete survey: ${notDone.length} surveyor(s) not done`,
      );
    }
    return this.surveyRepository.update(surveyId, { status: 'completed' });
  }

  // --- Media ---

  /**
   * Upload (or replace) the survey's boundary image.
   *
   * Eventually-consistent by contract: resolving means "the source is uploaded
   * and its render state recorded" — NOT necessarily "the image is displayable".
   * For a PDF (or any source needing async rasterization) the returned survey
   * may carry `boundary.status === 'processing'` with `renderRef === null`;
   * a later writeback (e.g. a Cloud Function) flips it to `ready`, which
   * propagates to all devices via the survey subscription.
   *
   * Replacement is safe against slow uploads: the previous boundary stays the
   * live one until the new upload records its state. Cleanup of the superseded
   * media is best-effort garbage collection, decoupled from this write path, so
   * a slow or failed new upload never blanks or breaks the existing boundary.
   */
  async setBoundaryImage(
    surveyId: string,
    fileName: string,
    data: ArrayBuffer | Uint8Array,
    onProgress?: (fraction: number) => void,
  ): Promise<Survey> {
    const previous = (await this.getSurvey(surveyId)).boundary;

    // The adapter owns storage layout, name sanitization, and any format
    // conversion; we pass a logical path (survey + role + original name).
    const path = `surveys/${surveyId}/boundary/${fileName}`;
    const result = await this.mediaRepository.upload(path, withoutPhotoMetadata(data), { onProgress });

    // TODO(media-fallback / Copilot C): this swaps the survey's sole `boundary`
    // field to the new asset before it is `ready`. For a still-`processing`
    // replacement (PDF/HEIC without a rasterizer) `getBoundaryImage()` then
    // returns `processing` and the UI blanks, even though the previous image is
    // still live in Storage. Only observable once async rasterization exists
    // (see Copilot E / the `Rasterizer` seam); a directly-renderable image
    // returns `ready` synchronously and never blanks.
    //   Suggested fix (Option 2 — explicit fallback): add
    //   `fallbackRenderRef?: string | null` to `MediaAsset`; when a `ready`
    //   previous asset is superseded by a still-`processing`/`failed` one, set
    //   `fallbackRenderRef = previous.renderRef` here, have `getBoundaryImage`
    //   render the fallback while `status !== 'ready'`, and clear it + GC the old
    //   group once the replacement reaches `ready`. No repo/persistence change is
    //   needed — MediaAsset rides inside the nested doc map that is written/read
    //   whole. Mirror the same change in `setLocationImage`/`getLocationImage`.
    const boundary: MediaAsset = {
      sourceRef: result.sourceRef,
      renderRef: result.renderRef,
      status: result.status,
      error: null,
    };
    const updated = await this.updateSurvey(surveyId, { boundary });

    // GC the superseded media group only once the REPLACEMENT is fully rendered
    // (`ready`). While the new upload is `processing`/`failed`, the previous
    // boundary stays live — a slow/failed/not-yet-rendered replacement must never
    // blank the existing image. A superseded-but-not-yet-`ready` group is instead
    // reclaimed later by the survey-completion sweep, keeping GC decoupled from
    // this write path. Best-effort and out-of-band — never fail the write path.
    if (previous && previous.sourceRef !== boundary.sourceRef && boundary.status === 'ready') {
      try {
        await this.mediaRepository.delete(previous.sourceRef);
      } catch {
        // Best-effort cleanup; a sweep on survey completion is the backstop.
      }
    }

    return updated;
  }

  /**
 * Upload (or replace) the location's equipment image.
 */
  async setLocationImage(
    surveyId: string,
    locationId: string,
    fileName: string,
    data: ArrayBuffer | Uint8Array,
    imageType: LocationImageType,
    onProgress?: (fraction: number) => void,
  ): Promise<Location> {

    const isEquipment = imageType === 'equipment';
    const existing = await this.locationRepository.findById(surveyId, locationId);
    if (!existing) throw new Error(`Entity ${locationId} not found`);
    const previous = isEquipment ? existing?.equipmentImage : existing?.frontViewImage;
    const fileStub = isEquipment ? 'equipment' : 'frontView';

    // The adapter owns storage layout, name sanitization, and any format
    // conversion; we pass a logical path (survey + role + original name).
    const path = `surveys/${surveyId}/locations/${locationId}/${fileStub}/${fileName}`;
    const result = await this.mediaRepository.upload(path, withoutPhotoMetadata(data), { onProgress });

    // TODO(media-fallback / Copilot C): same blank-on-replace issue as
    // `setBoundaryImage` — swapping the image field before the replacement is
    // `ready` blanks a still-live previous photo for `processing` PDF/HEIC
    // sources. Apply the Option 2 `fallbackRenderRef` fix here and in
    // `getLocationImage` alongside the boundary one. See setBoundaryImage.
    const image: MediaAsset = {
      sourceRef: result.sourceRef,
      renderRef: result.renderRef,
      status: result.status,
      error: null,
    };

    const updated = isEquipment
      ? await this.updateLocation(surveyId, locationId, { equipmentImage: image })
      : await this.updateLocation(surveyId, locationId, { frontViewImage: image });

    // GC the superseded media group only once the REPLACEMENT is fully rendered
    // (`ready`). While the new upload is `processing`/`failed`, the previous image
    // stays live — a slow/failed/not-yet-rendered replacement must never blank the
    // existing image. A superseded-but-not-yet-`ready` group is instead reclaimed
    // later by the survey-completion sweep, keeping GC decoupled from this write
    // path. Best-effort and out-of-band — never fail the write path.
    if (previous && previous.sourceRef !== image.sourceRef && image.status === 'ready') {
      try {
        await this.mediaRepository.delete(previous.sourceRef);
      } catch {
        // Best-effort cleanup; a sweep on survey completion is the backstop.
      }
    }

    return updated;
  }

  /**
   * Resolve the boundary image to a status-bearing result rather than throwing.
   * Callers can distinguish "not set", "still processing", "failed", and
   * "ready" (with a locally-available URL) and render each state appropriately.
   */
  async getBoundaryImage(surveyId: string): Promise<ImageResult> {
    const { boundary } = await this.getSurvey(surveyId);
    if (!boundary) return { status: 'none' };
    if (boundary.status === 'failed') {
      return { status: 'failed', error: boundary.error ?? null };
    }
    if (boundary.status !== 'ready' || !boundary.renderRef) {
      return { status: 'processing' };
    }
    const url = await this.mediaRepository.getDownloadUrl(boundary.renderRef);
    return { status: 'ready', url };
  }

  async getLocationImage(surveyId: string, locationId: string, imageType: LocationImageType): Promise<ImageResult> {
    const location = await this.locationRepository.findById(surveyId, locationId);
    const image = imageType === 'frontView' ? location?.frontViewImage : location?.equipmentImage;
    if (!image) return { status: 'none' };
    if (image.status === 'failed') {
      return { status: 'failed', error: image.error ?? null };
    }
    if (image.status !== 'ready' || !image.renderRef) {
      return { status: 'processing' };
    }
    const url = await this.mediaRepository.getDownloadUrl(image.renderRef);
    return { status: 'ready', url };
  }

  /**
   * Resolve a raw media reference (e.g. a figure's `imageRef`) to a
   * locally-available URI. Thin passthrough to the media repository used by
   * export/report tooling that already holds references from the report model.
   */
  async getMediaUrl(reference: string): Promise<string> {
    return this.mediaRepository.getDownloadUrl(reference);
  }


  // --- Locations ---

  async addLocation(surveyId: string, input: Omit<CreateLocationInput, 'surveyId'>): Promise<Location> {
    const location = await this.locationRepository.create({ surveyId, ...input });
    try {
      await this.withContext(surveyId, { type: 'location', locationId: location.id }, () => { });
      return location;
    } catch (e) {
      await this.locationRepository.delete(surveyId, location.id);
      throw e;
    }
  }

  async updateLocation(surveyId: string, locationId: string, input: UpdateLocationInput): Promise<Location> {
    await this.withContext(surveyId, { type: 'location', locationId, fields: Object.keys(input) }, (ctx) => {
      const idx = ctx.locations.findIndex(l => l.id === locationId);
      ctx.locations[idx] = { ...ctx.locations[idx], ...input };
    });
    return this.locationRepository.update(surveyId, locationId, input);
  }

  async removeLocation(surveyId: string, locationId: string): Promise<void> {
    const observations = await this.observationRepository.findByLocationId(surveyId, locationId);
    if (observations.length > 0) {
      throw new ValidationError('Cannot delete location with existing observations');
    }
    const surveyors = await this.surveyorRepository.findBySurveyId(surveyId);
    if (surveyors.some(s => s.locationId === locationId)) {
      throw new ValidationError('Cannot delete location while a surveyor is assigned to it');
    }
    await this.locationRepository.delete(surveyId, locationId);
  }

  // --- Surveyors ---

  async addSurveyor(surveyId: string, input: Omit<CreateSurveyorInput, 'surveyId'>): Promise<Surveyor> {
    const surveyor = await this.surveyorRepository.create({ surveyId, ...input });
    try {
      await this.withContext(surveyId, { type: 'surveyor', surveyorId: surveyor.id }, () => { });
      return surveyor;
    } catch (e) {
      await this.surveyorRepository.delete(surveyId, surveyor.id);
      throw e;
    }
  }

  async updateSurveyor(surveyId: string, surveyorId: string, input: UpdateSurveyorInput): Promise<Surveyor> {
    await this.withContext(surveyId, { type: 'surveyor', surveyorId, fields: Object.keys(input) }, (ctx) => {
      const idx = ctx.surveyors.findIndex(s => s.id === surveyorId);
      ctx.surveyors[idx] = { ...ctx.surveyors[idx], ...input };
    });
    return this.surveyorRepository.update(surveyId, surveyorId, input);
  }

  async completeSurveyor(surveyId: string, surveyorId: string): Promise<Surveyor> {
    return this.updateSurveyor(surveyId, surveyorId, { status: 'done' });
  }

  /**
   * Idempotent: returns the survey's lead, creating an unnamed one only when the
   * survey has no surveyors yet. Concurrent calls for the same survey share one creation.
   */
  async ensureLeadSurveyor(surveyId: string): Promise<Surveyor | null> {
    const pending = this.leadCreations.get(surveyId);
    if (pending) return pending;
    const creation = (async () => {
      const existing = await this.surveyorRepository.findBySurveyId(surveyId);
      if (existing.length > 0) return existing.find((s) => s.isLead) ?? null;
      return this.addSurveyor(surveyId, { name: '', isLead: true });
    })();
    this.leadCreations.set(surveyId, creation);
    try {
      return await creation;
    } finally {
      this.leadCreations.delete(surveyId);
    }
  }

  /**
   * Remove a surveyor. One who has recorded observations is anonymised instead
   * (their name is removed; their observations stay with the survey and show as
   * a removed surveyor), so their personal data goes but the survey stays whole.
   */
  /**
   * Remove a surveyor. Someone who has recorded observations is anonymised
   * instead (name removed, observations and location kept) so the report stays
   * whole; returns which happened.
   */
  async removeSurveyor(surveyId: string, surveyorId: string): Promise<'deleted' | 'anonymised'> {
    const observations = await this.observationRepository.findBySurveyId(surveyId);
    if (observations.some(o => o.surveyorId === surveyorId)) {
      const surveyor = await this.surveyorRepository.findById(surveyId, surveyorId);
      if (surveyor) {
        await this.surveyorRepository.update(surveyId, surveyorId, {
          name: null,
          data: { ...surveyor.data, removedAt: this.clock().toISOString() },
        });
      }
      return 'anonymised';
    }
    await this.surveyorRepository.delete(surveyId, surveyorId);
    return 'deleted';
  }

  // --- Observations ---

  async addObservation(input: CreateObservationInput): Promise<Observation> {
    const observation = await this.observationRepository.create(input);
    try {
      await this.withContext(input.surveyId, { type: 'observation', observationId: observation.id }, () => { });
      return observation;
    } catch (e) {
      await this.observationRepository.delete(input.surveyId, observation.id);
      throw e;
    }
  }

  async updateObservation(surveyId: string, observationId: string, input: UpdateObservationInput): Promise<Observation> {
    await this.withContext(surveyId, { type: 'observation', observationId, fields: Object.keys(input) }, (ctx) => {
      const idx = ctx.observations.findIndex(o => o.id === observationId);
      ctx.observations[idx] = { ...ctx.observations[idx], ...input };
    });
    return this.observationRepository.update(surveyId, observationId, input);
  }

  async removeObservation(surveyId: string, observationId: string): Promise<void> {
    await this.observationRepository.delete(surveyId, observationId);
  }

  // --- Helpers ---

  private async withContext(
    surveyId: string,
    change: SurveyChange,
    applyToContext: (context: SurveyContext) => void,
  ): Promise<SurveyContext> {
    const context = await this.surveyRepository.getSurveyContext(surveyId);
    applyToContext(context);
    this.validator.validate(context, change);
    return context;
  }

  private async createWithCodes(
    input: Omit<CreateSurveyInput, 'codes' | 'expiresAt' | 'termsAcceptedAt'> & { expiresAt?: Date },
  ): Promise<Survey> {
    const codes = await this.generateCodes();
    const now = this.clock();
    const survey = await this.surveyRepository.create({
      expiresAt: retentionDeadline(now),
      ...input,
      codes,
      termsAcceptedAt: now,
      status: 'draft',
    });
    await this.codeDirectory.put(codes.adminCode, { surveyId: survey.id, role: 'admin' });
    await this.codeDirectory.put(codes.surveyorCode, { surveyId: survey.id, role: 'surveyor' });
    return survey;
  }

  /** An image's displayable bytes, or null when there are none to be had right now. */
  private async readImage(asset: MediaAsset | null): Promise<{ fileName: string; bytes: Uint8Array } | null> {
    if (asset?.status !== 'ready' || !asset.renderRef) return null;
    const { renderRef } = asset;
    try {
      return { fileName: renderRef.slice(renderRef.lastIndexOf('/') + 1), bytes: await this.mediaRepository.read(renderRef) };
    } catch {
      return null;
    }
  }

  private async enterWithCode(rawCode: string, role: SurveyRole): Promise<SurveyContext> {
    // Codes are matched case-insensitively; generated codes are always lowercase.
    const code = normalizeSurveyCode(rawCode);
    const uid = await this.requireUid();
    // A code this device has used before resolves offline.
    const remembered = await this.codeDirectory.get(code);
    const target = remembered ?? (await this.membership.lookup(code));
    if (!target || target.role !== role) {
      throw new SurveyNotFoundError(`Survey not found for ${role} code`);
    }
    // Only a remembered code can mean this device is already in (joining again
    // is harmless); otherwise reading the survey before joining would be refused.
    const known = remembered ? await this.surveyRepository.findById(target.surveyId).catch(() => null) : null;
    const alreadyIn = !!known && known.memberUids.includes(uid)
      && (role !== 'admin' || known.adminUids.includes(uid));
    if (!alreadyIn) await this.membership.join(target.surveyId, code, role);
    await this.codeDirectory.put(code, target);
    return this.getSurveyContext(target.surveyId);
  }

  private async requireUid(): Promise<string> {
    const uid = this.membership.currentUid() ?? (await this.membership.waitForUid(SIGN_IN_WAIT_MS));
    if (!uid) throw new NotSignedInError();
    return uid;
  }

  /**
   * Two fresh, different codes. Online, each is checked against the codes in
   * use; offline it's accepted unchecked (a clash among ~2 billion codes is
   * negligible), and the backend rejects a clash when the survey syncs.
   */
  /**
   * Two distinct fresh codes. Not checked against the server, so creating works
   * offline; a code that turns out to be taken is replaced when the create syncs
   * (see FirebaseSurveyRepository.create).
   */
  private async generateCodes(): Promise<SurveyCodes> {
    const adminCode = generateSurveyCode();
    let surveyorCode = generateSurveyCode();
    while (surveyorCode === adminCode) surveyorCode = generateSurveyCode();
    return { adminCode, surveyorCode };
  }
}

/** Every stored media reference in a survey. */
function mediaRefs(context: SurveyContext): string[] {
  const assets: (MediaAsset | null | undefined)[] = [
    context.survey.boundary,
    ...context.locations.flatMap((l) => [l.frontViewImage, l.equipmentImage]),
  ];
  return assets.flatMap((a) => (a ? [a.sourceRef, a.renderRef].filter((r): r is string => !!r) : []));
}

