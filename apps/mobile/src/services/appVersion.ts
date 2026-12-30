import Constants from "expo-constants";

const parse = (version: string): number[] | null =>
    /^\d+(\.\d+)*$/.test(version) ? version.split(".").map(Number) : null;

/**
 * Whether `current` is older than `minimum`. False unless both are well-formed:
 * the app only refuses to run on a confident "too old".
 */
export function isBelowMinimum(current: string | null | undefined, minimum: string | null | undefined): boolean {
    const a = current ? parse(current) : null;
    const b = minimum ? parse(minimum) : null;
    if (!a || !b) return false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const diff = (a[i] ?? 0) - (b[i] ?? 0);
        if (diff !== 0) return diff < 0;
    }
    return false;
}

/** This build's version (app.json `version`). */
export function appVersion(): string | null {
    return Constants.expoConfig?.version ?? null;
}
