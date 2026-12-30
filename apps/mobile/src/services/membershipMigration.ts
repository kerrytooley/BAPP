import type { SurveyService } from "@bapp/domain";
import { markAdopted, unadoptedRecentSurveys } from "@services/recentSurveys";

/**
 * Make this device a member of every survey it used under 1.0 (its recent
 * surveys without the adopted flag). Run at startup while 1.0's codes are still
 * readable (the adoption window), so the switch-over to the membership rules
 * doesn't cut existing users off. Surveys that can't be adopted yet (offline,
 * not signed in) are tried again next time.
 */
export async function adoptRecentSurveys(service: SurveyService): Promise<{ adopted: number; pending: number }> {
    let adopted = 0;
    let pending = 0;
    for (const entry of await unadoptedRecentSurveys()) {
        if (await service.adoptSurvey(entry.surveyId, entry.role)) {
            await markAdopted(entry.surveyId, entry.role);
            adopted++;
        } else {
            pending++;
        }
    }
    return { adopted, pending };
}
