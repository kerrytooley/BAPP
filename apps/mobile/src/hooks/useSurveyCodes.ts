import { useEffect, useState } from "react";
import type { SurveyCodes } from "@bapp/domain";
import { useSurveyService } from "@services/surveyServiceContext";

/**
 * The survey's codes, for an admin. Codes live apart from the survey and only
 * admins can read them, so they're loaded on their own. `version` reloads them
 * (pass something that changes when codes may have, e.g. the survey's updatedAt).
 */
export function useSurveyCodes(surveyId: string | undefined, version?: unknown) {
    const service = useSurveyService();
    const [codes, setCodes] = useState<SurveyCodes | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!surveyId) return;
        let live = true;
        service.getCodes(surveyId).then(
            (loaded) => { if (live) { setCodes(loaded); setFailed(false); } },
            () => { if (live) setFailed(true); },
        );
        return () => { live = false; };
    }, [service, surveyId, version]);

    return { codes, failed };
}
