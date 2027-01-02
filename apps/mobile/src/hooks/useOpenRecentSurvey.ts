import { useState } from "react";
import type { SurveyContext } from "@bapp/domain";
import { useSurveyService } from "@services/surveyServiceContext";
import { recordRecentSurvey, type RecentSurvey } from "@services/recentSurveys";

/** Opens a survey from this device's list; `onOpened` then shows it. */
export function useOpenRecentSurvey(onOpened: (entry: RecentSurvey, context: SurveyContext) => void) {
    const service = useSurveyService();
    const [opening, setOpening] = useState<RecentSurvey | null>(null);
    const [failed, setFailed] = useState<RecentSurvey | null>(null);

    const open = async (entry: RecentSurvey) => {
        setFailed(null);
        setOpening(entry);
        try {
            // A survey used under 1.0: join it first, while that's still possible.
            const adopted = entry.adopted || await service.adoptSurvey(entry.surveyId, entry.role);
            const context = await service.getSurveyContext(entry.surveyId);
            void recordRecentSurvey(context.survey, entry.role, entry.surveyorId, undefined, { adopted });
            onOpened(entry, context);
        } catch (e) {
            console.error("Failed to open recent survey", e);
            setFailed(entry);
        } finally {
            setOpening(null);
        }
    };

    return { opening, failed, open, dismissFailure: () => setFailed(null) };
}
