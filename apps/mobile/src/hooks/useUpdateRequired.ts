import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { getAppSettings, watchAppSettings } from "@services/appSettings";
import { appVersion, isBelowMinimum } from "@services/appVersion";

type UpdateState = { required: boolean; storeUrl: string | null };

function evaluate(): UpdateState {
    const settings = getAppSettings();
    if (!settings) return { required: false, storeUrl: null };
    const ios = Platform.OS === "ios";
    const minimum = settings.text(ios ? "minVersionIos" : "minVersionAndroid");
    return {
        required: isBelowMinimum(appVersion(), minimum),
        storeUrl: settings.text(ios ? "storeUrlIos" : "storeUrlAndroid"),
    };
}

/** Whether this build is older than the minimum the backend supports (e.g. after the switch-over). */
export function useUpdateRequired(): UpdateState {
    const [state, setState] = useState(evaluate);
    useEffect(() => {
        let stopSettings: (() => void) | undefined;
        const refresh = () => {
            stopSettings?.();
            stopSettings = getAppSettings()?.onChange(() => setState(evaluate));
            setState(evaluate());
        };
        refresh();
        const stopWatching = watchAppSettings(refresh);
        return () => { stopWatching(); stopSettings?.(); };
    }, []);
    return state;
}
