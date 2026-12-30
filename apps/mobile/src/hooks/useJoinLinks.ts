import { useEffect, useRef } from "react";
import { Linking } from "react-native";
import { parseJoinLink } from "@services/joinLinks";

/**
 * Calls `onCode` with the surveyor code from each survey link the app is opened
 * with: the one that launched it, and any tapped while it's running.
 */
export function useJoinLinks(onCode: (code: string) => void): void {
    const latest = useRef(onCode);
    latest.current = onCode;

    useEffect(() => {
        let live = true;
        const handle = (url: string | null | undefined) => {
            const code = url ? parseJoinLink(url) : null;
            if (code && live) latest.current(code);
        };
        void Linking.getInitialURL().then(handle, () => { });
        const subscription = Linking.addEventListener("url", ({ url }) => handle(url));
        return () => {
            live = false;
            subscription.remove();
        };
    }, []);
}
