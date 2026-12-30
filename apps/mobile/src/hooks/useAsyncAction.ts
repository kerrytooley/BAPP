import { useCallback, useEffect, useRef, useState } from 'react';
import { useLoadingOverlay } from '@services/LoadingOverlayProvider';
import { haptics } from '@services/haptics';
import { reportError } from '@services/crashReporting';

export interface AsyncActionOptions {
    /** Shows the full-screen loader with this message while the action runs (after a short delay). */
    loadingMessage?: string;
    /** Light haptic tap when the action starts. Defaults to true. */
    haptic?: boolean;
}

/**
 * Wraps an async press handler so the UI can show it's working:
 * `pending` is true while it runs (drive a button's `loading` prop with it),
 * repeat taps are ignored until it settles, and the optional full-screen
 * loader is shown and cleared. The action should handle its own expected
 * errors; anything it throws is reported rather than left unhandled.
 */
export function useAsyncAction<A extends unknown[]>(
    action: (...args: A) => unknown,
    { loadingMessage, haptic = true }: AsyncActionOptions = {},
): { run: (...args: A) => Promise<void>; pending: boolean } {
    const [pending, setPending] = useState(false);
    const running = useRef(false);
    const mounted = useRef(true);
    const latestAction = useRef(action);
    const overlay = useLoadingOverlay();

    useEffect(() => {
        latestAction.current = action;
    });

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const run = useCallback(async (...args: A) => {
        if (running.current) return;
        running.current = true;
        setPending(true);
        if (haptic) haptics.tap();
        const hide = loadingMessage ? overlay.show(loadingMessage) : undefined;
        try {
            await latestAction.current(...args);
        } catch (e) {
            haptics.error();
            reportError(e, loadingMessage ? `Failed while "${loadingMessage}"` : 'Async action failed');
        } finally {
            hide?.();
            running.current = false;
            if (mounted.current) setPending(false);
        }
    }, [haptic, loadingMessage, overlay]);

    return { run, pending };
}
