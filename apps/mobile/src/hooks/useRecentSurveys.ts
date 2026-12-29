import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { loadRecentSurveys, type RecentSurvey } from "@services/recentSurveys";

export function useRecentSurveys() {
    const [surveys, setSurveys] = useState<RecentSurvey[]>([]);
    // Loads can finish out of order (a focus reload started before a removal);
    // only the newest one may set the list, or a removed survey reappears.
    const latest = useRef(0);

    const refresh = useCallback(async () => {
        const load = ++latest.current;
        const list = await loadRecentSurveys();
        if (load === latest.current) setSurveys(list);
    }, []);

    useFocusEffect(useCallback(() => {
        void refresh();
    }, [refresh]));

    return { surveys, refresh };
}
