import { useLayoutEffect, useRef, useState } from 'react';

/** Work that finishes sooner than this never shows a loader, so quick actions don't flash. */
export const LOADING_SHOW_DELAY_MS = 150;
/** Once shown, a loader stays at least this long so it reads as a deliberate transition, not a flicker. */
export const LOADING_MIN_VISIBLE_MS = 400;

export interface DelayedVisibilityOptions {
    delayMs?: number;
    minVisibleMs?: number;
}

/**
 * Turns a raw "busy" flag into a flicker-free "show the loader" flag: it only
 * turns on after `delayMs` of continuous activity and, once on, stays on for
 * at least `minVisibleMs`.
 */
export function useDelayedVisibility(
    active: boolean,
    { delayMs = LOADING_SHOW_DELAY_MS, minVisibleMs = LOADING_MIN_VISIBLE_MS }: DelayedVisibilityOptions = {},
): boolean {
    const [visible, setVisible] = useState(false);
    const shownAt = useRef(0);

    // A layout effect runs as part of the commit, so a stale "show" timer is
    // always cleared before it can fire once the work has finished.
    useLayoutEffect(() => {
        if (active && !visible) {
            const timer = setTimeout(() => {
                shownAt.current = Date.now();
                setVisible(true);
            }, delayMs);
            return () => clearTimeout(timer);
        }
        if (!active && visible) {
            const remaining = Math.max(0, minVisibleMs - (Date.now() - shownAt.current));
            const timer = setTimeout(() => setVisible(false), remaining);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [active, visible, delayMs, minVisibleMs]);

    return visible;
}
