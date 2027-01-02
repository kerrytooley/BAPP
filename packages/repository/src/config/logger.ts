// Pluggable diagnostics for the Firebase repositories. Defaults to the console;
// the app swaps in a remote sink (e.g. Crashlytics) via `setRepositoryLogger` so
// lookups and failures from release builds are visible off-device.

export interface RepositoryLogger {
  /** Breadcrumb describing what the repository is doing. */
  log(message: string): void;
  /** A failure worth reporting, with a short description of the operation. */
  error(error: unknown, context: string): void;
}

const consoleLogger: RepositoryLogger = {
  log: (message) => console.log(`[firebase] ${message}`),
  error: (error, context) => console.error(`[firebase] ${context}:`, error),
};

let current: RepositoryLogger = consoleLogger;

export function setRepositoryLogger(logger: RepositoryLogger | null): void {
  current = logger ?? consoleLogger;
}

export function repoLog(message: string): void {
  current.log(message);
}

export function repoError(error: unknown, context: string): void {
  current.error(error, context);
}

/** Firestore error code (e.g. `permission-denied`, `unavailable`) or the message. */
export function describeError(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string') return code;
  return error instanceof Error ? error.message : String(error);
}

/** Firestore or Storage error code without the native SDK's `firestore/` or `storage/` prefix (e.g. `permission-denied`). */
export function errorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code.replace(/^(firestore|storage)\//, '') : null;
}
