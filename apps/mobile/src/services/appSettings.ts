/** Settings the backend publishes to the app (Firebase: `config/flags`). */
export interface AppSettings {
    text(key: "minVersionIos" | "minVersionAndroid" | "storeUrlIos" | "storeUrlAndroid"): string | null;
    onChange(listener: () => void): () => void;
}

let current: AppSettings | null = null;
const watchers = new Set<() => void>();

/** Set by the backend wiring once it has a settings source (null: none). */
export function setAppSettings(settings: AppSettings | null): void {
    current = settings;
    for (const watcher of watchers) watcher();
}

export function getAppSettings(): AppSettings | null {
    return current;
}

/** Called when the settings source is replaced. */
export function watchAppSettings(watcher: () => void): () => void {
    watchers.add(watcher);
    return () => watchers.delete(watcher);
}
