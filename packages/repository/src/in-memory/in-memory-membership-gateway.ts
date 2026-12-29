import { removedUids, type CodeTarget, type MemberRemoval, type MembershipGateway, type SurveyCodes, type SurveyRole } from '@bapp/domain';
import type { Identity, InMemorySurveyRepository } from './in-memory-survey-repository';

/**
 * In-memory membership: the device identity is a settable uid, and joins and
 * code swaps act directly on the in-memory survey store. `offline` makes
 * lookups reject the way the real backend does without a connection.
 */
export class InMemoryMembershipGateway implements MembershipGateway, Identity {
  offline = false;

  constructor(private readonly surveys: InMemorySurveyRepository, private uid: string | null = 'local-device') { }

  /** Switch device (tests): later calls act as this identity. */
  signInAs(uid: string | null): void {
    this.uid = uid;
  }

  currentUid(): string | null {
    return this.uid;
  }

  async waitForUid(): Promise<string | null> {
    return this.uid;
  }

  async lookup(code: string): Promise<CodeTarget | null> {
    if (this.offline) throw Object.assign(new Error('offline'), { code: 'unavailable' });
    return this.surveys.resolveCode(code);
  }

  async join(surveyId: string, code: string, role: SurveyRole): Promise<void> {
    if (!this.uid) throw new Error('Not signed in');
    const target = this.surveys.resolveCode(code);
    if (!target || target.surveyId !== surveyId || target.role !== role) {
      throw Object.assign(new Error('permission denied'), { code: 'permission-denied' });
    }
    this.surveys.addMember(surveyId, this.uid, role);
  }

  async legacyCode(surveyId: string, role: SurveyRole): Promise<string | null> {
    if (this.offline) throw Object.assign(new Error('offline'), { code: 'unavailable' });
    const codes = this.surveys.storedCodes(surveyId);
    return codes ? (role === 'admin' ? codes.adminCode : codes.surveyorCode) : null;
  }

  async replaceCodes(surveyId: string, previous: SurveyCodes, next: SurveyCodes, remove: MemberRemoval): Promise<void> {
    const current = await this.surveys.getCodes(surveyId);
    if (!current || current.adminCode !== previous.adminCode) {
      throw Object.assign(new Error('permission denied'), { code: 'permission-denied' });
    }
    const survey = await this.surveys.findById(surveyId);
    this.surveys.swapCodes(surveyId, next, removedUids(survey?.memberUids ?? [], remove));
  }
}
