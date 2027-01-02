import type { MediaAsset } from './media';
import type { SurveyCodes } from '../membership';

export type SurveyStatus = 'draft' | 'active' | 'completed';

export interface Weather {
  temperature: string,
  cloudCover: string,
  humidity: string,
  wind: string,
  rain: string
}

/** A point on the map, in decimal degrees (WGS84). */
export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface Survey {
  id: string;
  /**
   * Groups the visits to one site: visits share a random id. It isn't a secret
   * and grants no access. Null only for a survey made before visits existed that
   * hasn't had one added (see SurveyService.addVisit).
   */
  projectId: string | null;
  name: string | null;
  postcode: string | null;
  /** The exact site, as marked on a map by the admin. A postcode can cover several sites. */
  sitePin: Coordinates | null;
  date: Date | null;
  sunsetTime: Date | null;
  startTime: Date | null;
  endTime: Date | null;
  boundary: MediaAsset | null;
  status: SurveyStatus;
  startWeather: Weather | null;
  endWeather: Weather | null;
  data: Record<string, unknown>;
  /** When the survey is deleted automatically. Null only for a survey created
   *  before retention existed and not yet backfilled. */
  expiresAt: Date | null;
  /** Devices (anonymous ids) that have joined, and which of them are admins. */
  memberUids: string[];
  adminUids: string[];
  /** The terms the creating admin accepted, and when. */
  termsVersion: string | null;
  termsAcceptedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CreateSurveyInput = {
  // Join codes are generated and normalized by the domain service, never by a
  // repository, so every backend persists identical codes. Codes are stored
  // apart from the survey (only admins can read them back): see SurveyRepository.getCodes.
  codes: SurveyCodes;
  expiresAt: Date;
  termsVersion: string;
  termsAcceptedAt: Date;
  projectId?: string | null;
  name?: string | null;
  postcode?: string | null;
  sitePin?: Coordinates | null;
  date?: Date | null;
  sunsetTime?: Date | null;
  startTime?: Date | null;
  endTime?: Date | null;
  boundary?: MediaAsset | null;
  status?: SurveyStatus;
  startWeather?: Weather | null;
  endWeather?: Weather | null;
  data?: Record<string, unknown>;
};

/** A fully-defaulted survey minus the fields each backend owns (id, timestamps,
 *  membership, which comes from the signed-in identity). */
export type NewSurveyFields = Omit<Survey, 'id' | 'createdAt' | 'updatedAt' | 'memberUids' | 'adminUids'>;

/**
 * Apply business-field defaults to a create input, producing a complete survey
 * shape (minus id/timestamps). Centralizing this keeps every repository backend
 * agreeing on what a new survey *is*, instead of each hand-coding `?? default`.
 */
export function applySurveyDefaults(input: CreateSurveyInput): NewSurveyFields {
  return {
    projectId: input.projectId ?? null,
    name: input.name ?? null,
    postcode: input.postcode ?? null,
    sitePin: input.sitePin ?? null,
    date: input.date ?? null,
    sunsetTime: input.sunsetTime ?? null,
    startTime: input.startTime ?? null,
    endTime: input.endTime ?? null,
    boundary: input.boundary ?? null,
    status: input.status ?? 'draft',
    startWeather: input.startWeather ?? null,
    endWeather: input.endWeather ?? null,
    data: input.data ?? {},
    expiresAt: input.expiresAt,
    termsVersion: input.termsVersion,
    termsAcceptedAt: input.termsAcceptedAt,
  };
}

/** A survey's times as real moments, anchored to its date. */
export interface SurveySchedule {
  start: Date | null;
  sunset: Date | null;
  end: Date | null;
}

const atTimeOf = (day: Date, time: Date): Date => {
  const moment = new Date(day);
  moment.setHours(time.getHours(), time.getMinutes(), 0, 0);
  return moment;
};

/**
 * Stored times carry only a time of day. Sunrise/sunset and end that fall
 * earlier in the day than the start are the next day (surveys can cross midnight).
 */
export function surveySchedule(
  survey: Pick<Survey, 'date' | 'startTime' | 'sunsetTime' | 'endTime'>,
): SurveySchedule {
  const { date, startTime, sunsetTime, endTime } = survey;
  const start = startTime ? atTimeOf(date ?? startTime, startTime) : null;
  const afterStart = (time: Date | null): Date | null => {
    if (!time) return null;
    const moment = atTimeOf(start ?? date ?? time, time);
    if (start && moment <= start) moment.setDate(moment.getDate() + 1);
    return moment;
  };
  return { start, sunset: afterStart(sunsetTime), end: afterStart(endTime) };
}

export type UpdateSurveyInput = Partial<{
  projectId: string | null;
  name: string | null;
  postcode: string | null;
  sitePin: Coordinates | null;
  date: Date | null;
  sunsetTime: Date | null;
  startTime: Date | null;
  endTime: Date | null;
  boundary: MediaAsset | null;
  status: SurveyStatus;
  startWeather: Weather | null;
  endWeather: Weather | null;
  data: Record<string, unknown>;
  /** Admins may bring the deletion date forward, never push it back. */
  expiresAt: Date;
}>;
