/**
 * Survey membership: how a device gets access to a survey (FIREBASE_ARCHITECTURE.md,
 * "Survey membership"). A device joins with a code; the backend records it as a
 * member, or an admin for the admin code. Codes are credentials: they are never
 * logged and only admins can read them back.
 */

export type SurveyRole = 'admin' | 'surveyor';

export interface SurveyCodes {
  adminCode: string;
  surveyorCode: string;
}

/** What a code resolves to. */
export interface CodeTarget {
  surveyId: string;
  role: SurveyRole;
}

/** Which devices to remove: these ones, or everyone except one (read from the backend, not a possibly stale copy). */
export type MemberRemoval = { uids: string[] } | { allExcept: string };

/** The devices `remove` takes off a member list. */
export function removedUids(memberUids: string[], remove: MemberRemoval): string[] {
  return 'uids' in remove ? remove.uids.filter((u) => memberUids.includes(u)) : memberUids.filter((u) => u !== remove.allExcept);
}

/**
 * Backend side of membership. Writes are offline-first (queued, like every other
 * write); only `lookup` needs a connection.
 */
export interface MembershipGateway {
  /** The signed-in identity (an anonymous id, one per install), or null before sign-in completes. */
  currentUid(): string | null;
  /** Wait briefly for sign-in to complete. Resolves null if it doesn't. */
  waitForUid(timeoutMs: number): Promise<string | null>;
  /**
   * Resolve a code to its survey. Resolves null only when no survey has the code;
   * rejects when the backend can't be reached to check (e.g. offline).
   */
  lookup(code: string): Promise<CodeTarget | null>;
  /** Record this device as a member (and admin, for an admin code) of the survey. */
  join(surveyId: string, code: string, role: SurveyRole): Promise<void>;
  /**
   * Replace both codes, removing the given devices (everyone else keeps access).
   * The old codes stop working. Needs a connection.
   */
  replaceCodes(surveyId: string, previous: SurveyCodes, next: SurveyCodes, remove: MemberRemoval): Promise<void>;
  /**
   * The code for `role` as 1.0 stored it, on the survey document. Readable only
   * while the adoption rules are live; null once it isn't (or was never there).
   */
  legacyCode(surveyId: string, role: SurveyRole): Promise<string | null>;
}

/**
 * The codes this device has used, kept on the device (in secure storage) so a
 * code can be re-entered offline once it has been used once.
 */
export interface CodeDirectory {
  get(code: string): Promise<CodeTarget | null>;
  put(code: string, target: CodeTarget): Promise<void>;
  /** Forget every code for a survey (it was deleted, expired or the codes changed). */
  forgetSurvey(surveyId: string): Promise<void>;
}

/** A CodeDirectory that remembers nothing (tests, and backends without device storage). */
export class InMemoryCodeDirectory implements CodeDirectory {
  private readonly entries = new Map<string, CodeTarget>();
  async get(code: string): Promise<CodeTarget | null> {
    return this.entries.get(code) ?? null;
  }
  async put(code: string, target: CodeTarget): Promise<void> {
    this.entries.set(code, { ...target });
  }
  async forgetSurvey(surveyId: string): Promise<void> {
    for (const [code, target] of this.entries) {
      if (target.surveyId === surveyId) this.entries.delete(code);
    }
  }
}

/**
 * Retention: a survey is deleted automatically this long after it's created.
 * The rules cap it at 120 days after the server's clock; 119 leaves a day for a
 * fast device clock (FIREBASE_ARCHITECTURE.md, "Data retention").
 */
export const SURVEY_RETENTION_DAYS = 119;
const DAY_MS = 24 * 60 * 60 * 1000;

export function retentionDeadline(createdAt: Date): Date {
  return new Date(createdAt.getTime() + SURVEY_RETENTION_DAYS * DAY_MS);
}

/** The terms an admin accepts when creating a survey (or joining as admin). */
export const CURRENT_TERMS_VERSION = 'draft-1';

/** Thrown when the device can't act on a survey yet because it hasn't signed in (first launch offline). */
export class NotSignedInError extends Error {
  constructor(message = 'BAPP needs a connection the first time it is used') {
    super(message);
    this.name = 'NotSignedInError';
  }
}

/** Thrown for an action that needs a connection (e.g. deleting a survey). */
export class ConnectionRequiredError extends Error {
  constructor(message = 'This needs a connection') {
    super(message);
    this.name = 'ConnectionRequiredError';
  }
}
