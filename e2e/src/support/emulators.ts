import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Firebase Emulator Suite helpers for the e2e run. The app under test is built
 * with `EXPO_PUBLIC_USE_FIREBASE=true EXPO_PUBLIC_FIREBASE_EMULATOR=true`, so it
 * talks to these emulators on localhost (ports from firebase/firebase.json).
 */

// Must match the project id in the app's GoogleService-Info.plist /
// google-services.json: the emulators run in single-project mode.
export const PROJECT_ID = process.env.FIREBASE_PROJECT_ID ?? 'bapp-ca44b';
const HOST = process.env.FIREBASE_EMULATOR_HOST ?? '127.0.0.1';
const HUB = `http://${HOST}:4400`;
const FIRESTORE = `http://${HOST}:8080`;
const AUTH = `http://${HOST}:9099`;
const DOCUMENTS = `${FIRESTORE}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const REQUIRED_EMULATORS = ['auth', 'firestore', 'storage'];
// "owner" bypasses security rules on the Firestore emulator REST API.
const ADMIN_HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const FIREBASE_DIR = path.resolve(__dirname, '../../../firebase');
const START_TIMEOUT_MS = 90_000;

let emulatorProcess: ChildProcess | undefined;

/** The emulators the hub reports as running, or undefined if no hub is up. */
async function runningEmulators(): Promise<string[] | undefined> {
    try {
        const res = await fetch(`${HUB}/emulators`);
        return res.ok ? Object.keys((await res.json()) as object) : undefined;
    } catch {
        return undefined;
    }
}

const hasRequired = (running: string[]) => REQUIRED_EMULATORS.every((name) => running.includes(name));

/** Reuse running emulators, or start Auth/Firestore/Storage and wait until ready. */
export async function ensureEmulatorsRunning(): Promise<void> {
    const running = await runningEmulators();
    if (running) {
        if (!hasRequired(running)) {
            throw new Error(
                `[e2e] Firebase emulators are already running without ${REQUIRED_EMULATORS.join('/')} (found: ${running.join(', ')}). Stop them and rerun.`,
            );
        }
        console.log('[e2e] Reusing the Firebase emulators already running.');
        return;
    }

    console.log(`[e2e] Starting the Firebase emulators (project ${PROJECT_ID})...`);
    // Drop wdio's tsx loader env: the CLI is plain Node and would otherwise try
    // to load a tsconfig relative to firebase/.
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    delete env.TSX_TSCONFIG_PATH;
    const child = spawn(
        'firebase',
        ['emulators:start', '--only', 'auth,firestore,storage', '--project', PROJECT_ID],
        // Not detached: a Ctrl-C on the run also reaches the CLI, which then
        // shuts down its Java emulators itself.
        { cwd: FIREBASE_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    emulatorProcess = child;

    let output = '';
    child.stdout?.on('data', (chunk) => (output += chunk));
    child.stderr?.on('data', (chunk) => (output += chunk));
    let exited = false;
    child.on('exit', () => (exited = true));
    child.on('error', (error) => {
        exited = true;
        output += String(error);
    });

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
        if (exited) {
            emulatorProcess = undefined;
            throw new Error(`[e2e] The Firebase emulators exited during startup:\n${output}`);
        }
        const started = await runningEmulators();
        if (started && hasRequired(started)) {
            console.log('[e2e] The Firebase emulators are ready.');
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    await stopEmulators();
    throw new Error(`[e2e] The Firebase emulators did not start within ${START_TIMEOUT_MS / 1000}s:\n${output}`);
}

/** Stop the emulators, but only if this run started them. */
export async function stopEmulators(): Promise<void> {
    const child = emulatorProcess;
    emulatorProcess = undefined;
    if (!child?.pid || child.exitCode !== null) return;

    // SIGINT lets the CLI stop its Java emulators; SIGKILL would orphan them.
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGINT');
    const timeout = setTimeout(() => {
        console.warn('[e2e] The Firebase emulators are slow to stop; check ports 4400/8080/9099/9199.');
    }, 30_000);
    await exited;
    clearTimeout(timeout);
}

/** Delete every Firestore document in the emulator project. */
export async function clearFirestore(): Promise<void> {
    // The emulator sometimes cancels a clear (499) while it is still tearing
    // down the last scenario's listeners; it succeeds on a retry.
    for (let attempt = 1; ; attempt++) {
        const res = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {
            method: 'DELETE',
        }).catch((error: unknown) => {
            throw new Error(`[e2e] The Firestore emulator isn't reachable at ${FIRESTORE}: ${String(error)}`);
        });
        if (res.ok) return;
        const body = await res.text();
        if (res.status !== 499 || attempt >= 5) {
            throw new Error(`[e2e] Failed to clear the Firestore emulator: ${res.status} ${body}`);
        }
        await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
}

/**
 * The two rules sets of the membership rollout: `adoption` (firestore.rules,
 * live while 1.0 and 1.1 coexist) and `membership` (after the switch-over).
 */
export type RulesSet = 'adoption' | 'membership';

const RULES_FILES: Record<RulesSet, { firestore: string; storage: string }> = {
    adoption: { firestore: 'firestore.rules', storage: 'storage.rules' },
    membership: { firestore: 'firestore.membership.rules', storage: 'storage.membership.rules' },
};

let loadedRules: RulesSet | undefined;

/** Load a rules set into the Firestore and Storage emulators (skipped if already loaded). */
export async function loadRules(set: RulesSet): Promise<void> {
    if (loadedRules === set) return;
    const files = RULES_FILES[set];
    const body = (name: string) => JSON.stringify({
        rules: { files: [{ name, content: readFileSync(path.join(FIREBASE_DIR, name), 'utf8') }] },
    });
    const responses = await Promise.all([
        fetch(`${FIRESTORE}/emulator/v1/projects/${PROJECT_ID}:securityRules`, { method: 'PUT', body: body(files.firestore) }),
        fetch(`${STORAGE}/internal/setRules`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: body(files.storage) }),
    ]);
    for (const res of responses) {
        if (!res.ok) throw new Error(`[e2e] Couldn't load the ${set} rules: ${res.status} ${await res.text()}`);
    }
    loadedRules = set;
    console.log(`[e2e] Loaded the ${set} rules.`);
}

/** A document by path, read as the owner (bypassing the rules), or undefined. */
async function getDocument(docPath: string): Promise<Record<string, unknown> | undefined> {
    const res = await fetch(`${DOCUMENTS}/${docPath}`, { headers: ADMIN_HEADERS });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`[e2e] Firestore emulator read failed: ${res.status} ${await res.text()}`);
    return (await res.json()) as Record<string, unknown>;
}

/**
 * Find surveys in the emulator by their admin or surveyor code. Surveys made
 * by 1.0, or by 1.1 while the legacy flag is on, carry the code as a field;
 * otherwise it resolves through `joinCodes/{code}`.
 */
export async function findSurveys(
    field: 'adminCode' | 'surveyorCode',
    value: string,
): Promise<Record<string, unknown>[]> {
    const legacy = await findSurveysByField(field, value);
    if (legacy.length > 0) return legacy;
    const joinCode = await getDocument(`joinCodes/${value}`);
    const fields = joinCode?.fields as Record<string, { stringValue?: string }> | undefined;
    const role = field === 'adminCode' ? 'admin' : 'surveyor';
    const surveyId = fields?.surveyId?.stringValue;
    if (!surveyId || fields?.role?.stringValue !== role) return [];
    const survey = await getDocument(`surveys/${surveyId}`);
    return survey ? [survey] : [];
}

async function findSurveysByField(
    field: 'adminCode' | 'surveyorCode',
    value: string,
): Promise<Record<string, unknown>[]> {
    const res = await fetch(`${DOCUMENTS}:runQuery`, {
        method: 'POST',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
            structuredQuery: {
                from: [{ collectionId: 'surveys' }],
                where: {
                    fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } },
                },
            },
        }),
    });
    if (!res.ok) {
        throw new Error(`[e2e] Firestore emulator query failed: ${res.status} ${await res.text()}`);
    }
    const rows = (await res.json()) as { document?: Record<string, unknown> }[];
    return rows.flatMap((row) => (row.document ? [row.document] : []));
}

type FirestoreDoc = { name: string; updateTime: string };

async function listChildren(parent: string, collectionId: string): Promise<FirestoreDoc[]> {
    const res = await fetch(`${FIRESTORE}/v1/${parent}/${collectionId}?pageSize=300`, { headers: ADMIN_HEADERS });
    if (!res.ok) {
        throw new Error(`[e2e] Firestore emulator list failed: ${res.status} ${await res.text()}`);
    }
    return ((await res.json()) as { documents?: FirestoreDoc[] }).documents ?? [];
}

/** A fingerprint of the survey and its child documents, or undefined if it isn't saved yet. */
async function surveySnapshot(adminCode: string): Promise<string | undefined> {
    const [survey] = (await findSurveys('adminCode', adminCode)) as unknown as FirestoreDoc[];
    if (!survey) return undefined;
    const children = await Promise.all(
        ['locations', 'surveyors', 'observations'].map((id) => listChildren(survey.name, id)),
    );
    return JSON.stringify([survey, ...children.flat()].map(({ name, updateTime }) => [name, updateTime]));
}

/**
 * Wait until the survey with this admin code is in the emulator and has stopped
 * changing, i.e. the phone that made the changes has finished syncing them. The
 * app writes offline-first, so changes can still be queued on the phone just
 * after the UI shows them.
 */
export async function waitForSurveyToSync(adminCode: string, timeoutMs = 30_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let previous: string | undefined;
    let stableSince = 0;
    while (Date.now() < deadline) {
        const current = await surveySnapshot(adminCode);
        if (current && current === previous) {
            if (Date.now() - stableSince >= 1500) return;
        } else {
            previous = current;
            stableSince = Date.now();
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`[e2e] The survey with admin code ${adminCode} didn't sync to the Firestore emulator within ${timeoutMs / 1000}s`);
}

/** How many users the Auth emulator has (each fresh app launch signs in anonymously). */
export async function countAuthUsers(): Promise<number> {
    const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:query`, {
        method: 'POST',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ returnUserInfo: false }),
    });
    if (!res.ok) {
        throw new Error(`[e2e] Auth emulator query failed: ${res.status} ${await res.text()}`);
    }
    return Number(((await res.json()) as { recordsCount?: string }).recordsCount ?? 0);
}

/** Wait until the Auth emulator has more than `count` users, i.e. the app has signed in. */
export async function waitForNewSignIn(count: number, timeoutMs = 30_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while ((await countAuthUsers()) <= count) {
        if (Date.now() > deadline) {
            throw new Error(`[e2e] The app didn't sign in to the Auth emulator within ${timeoutMs / 1000}s`);
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
}

type FirestoreValue = Record<string, unknown>;

/** Converts a Firestore REST value (`{ stringValue: … }` etc.) to plain JSON. */
function decodeValue(value: FirestoreValue): unknown {
    if ('nullValue' in value) return null;
    if ('stringValue' in value) return value.stringValue;
    if ('booleanValue' in value) return value.booleanValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('doubleValue' in value) return value.doubleValue;
    if ('timestampValue' in value) return value.timestampValue;
    if ('referenceValue' in value) return value.referenceValue;
    if ('arrayValue' in value) {
        const values = (value.arrayValue as { values?: FirestoreValue[] }).values ?? [];
        return values.map(decodeValue);
    }
    if ('mapValue' in value) {
        return decodeFields((value.mapValue as { fields?: Record<string, FirestoreValue> }).fields);
    }
    return undefined;
}

function decodeFields(fields: Record<string, FirestoreValue> = {}): Record<string, unknown> {
    return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

/** A document's fields as plain JSON, plus its id and full path. */
export type SurveyDoc = { id: string; path: string } & Record<string, unknown>;

function toDoc(doc: { name: string; fields?: Record<string, FirestoreValue> }): SurveyDoc {
    return { ...decodeFields(doc.fields), id: doc.name.split('/').pop()!, path: doc.name };
}

/** The survey with this admin code, as plain JSON. */
export async function surveyByAdminCode(adminCode: string): Promise<SurveyDoc> {
    const [survey] = (await findSurveys('adminCode', adminCode)) as { name: string; fields?: Record<string, FirestoreValue> }[];
    if (!survey) throw new Error(`[e2e] No survey with admin code ${adminCode} in the Firestore emulator`);
    return toDoc(survey);
}

/** A survey's child documents (`surveyors`, `locations` or `observations`), as plain JSON. */
export async function surveyChildren(
    adminCode: string,
    collection: 'surveyors' | 'locations' | 'observations',
): Promise<SurveyDoc[]> {
    const survey = await surveyByAdminCode(adminCode);
    const docs = (await listChildren(survey.path, collection)) as unknown as { name: string; fields?: Record<string, FirestoreValue> }[];
    return docs.map(toDoc);
}

/** Polls `read` until `check` passes (it should throw while it doesn't), so steps wait for the phone to sync. */
export async function eventually<T>(
    read: () => Promise<T>,
    check: (value: T) => void,
    { timeoutMs = 30_000, intervalMs = 500 } = {},
): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const value = await read();
        try {
            check(value);
            return value;
        } catch (error) {
            if (Date.now() > deadline) throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
}

const STORAGE = `http://${HOST}:9199`;
export const STORAGE_BUCKET = process.env.FIREBASE_STORAGE_BUCKET ?? `${PROJECT_ID}.firebasestorage.app`;

export type StorageObject = { name: string; size: number; contentType?: string };

/** Objects in the Storage emulator under `prefix`, a folder ending in `/` (or empty for all). */
/** The bytes of a stored object. */
export async function storageObjectBytes(name: string): Promise<Uint8Array> {
    const url = `${STORAGE}/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(name)}?alt=media`;
    const res = await fetch(url, { headers: ADMIN_HEADERS });
    if (!res.ok) throw new Error(`[e2e] Storage emulator download failed: ${res.status} ${await res.text()}`);
    return new Uint8Array(await res.arrayBuffer());
}

export async function storageObjects(prefix = ''): Promise<StorageObject[]> {
    const url = `${STORAGE}/v0/b/${STORAGE_BUCKET}/o?prefix=${encodeURIComponent(prefix)}`;
    const res = await fetch(url, { headers: ADMIN_HEADERS });
    if (!res.ok) throw new Error(`[e2e] Storage emulator list failed: ${res.status} ${await res.text()}`);
    const { items = [] } = (await res.json()) as { items?: { name: string }[] };
    return Promise.all(items.map(async ({ name }) => {
        const meta = await fetch(`${STORAGE}/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(name)}`, { headers: ADMIN_HEADERS });
        const { size, contentType } = (await meta.json()) as { size: string; contentType?: string };
        return { name, size: Number(size), contentType };
    }));
}
