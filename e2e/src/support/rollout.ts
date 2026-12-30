import { spawn } from 'node:child_process';
import path from 'node:path';

import { PROJECT_ID } from './emulators';

/**
 * Helpers for the membership rollout journey: surveys shaped like 1.0 made
 * them, the operator's migrations, and changes made "on another phone".
 * Everything goes to the local emulators only.
 */

const HOST = process.env.FIREBASE_EMULATOR_HOST ?? '127.0.0.1';
const FIRESTORE_HOST = `${HOST}:8080`;
const STORAGE_HOST = `${HOST}:9199`;
const DOCUMENTS = `http://${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const ADMIN_HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const MIGRATE_CLI = path.resolve(__dirname, '../../../firebase/admin/src/cli.mjs');

type Plain = string | number | boolean | null | Date | Plain[] | { [key: string]: Plain };

function encode(value: Plain): Record<string, unknown> {
    if (value === null) return { nullValue: null };
    if (value instanceof Date) return { timestampValue: value.toISOString() };
    if (typeof value === 'string') return { stringValue: value };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
    return { mapValue: { fields: encodeFields(value) } };
}

const encodeFields = (data: Record<string, Plain>) =>
    Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encode(value)]));

/** Write a document as the owner (bypassing the rules), as 1.0 or an operator would leave it. */
async function writeDocument(docPath: string, data: Record<string, Plain>): Promise<void> {
    const res = await fetch(`${DOCUMENTS}/${docPath}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ fields: encodeFields(data) }),
    });
    if (!res.ok) throw new Error(`[e2e] Couldn't write ${docPath}: ${res.status} ${await res.text()}`);
}

async function deleteDocument(docPath: string): Promise<void> {
    const res = await fetch(`${DOCUMENTS}/${docPath}`, { method: 'DELETE', headers: ADMIN_HEADERS });
    if (!res.ok && res.status !== 404) throw new Error(`[e2e] Couldn't delete ${docPath}: ${res.status} ${await res.text()}`);
}

async function listIds(collectionPath: string): Promise<string[]> {
    const res = await fetch(`${DOCUMENTS}/${collectionPath}?pageSize=300`, { headers: ADMIN_HEADERS });
    if (!res.ok) throw new Error(`[e2e] Couldn't list ${collectionPath}: ${res.status} ${await res.text()}`);
    const { documents = [] } = (await res.json()) as { documents?: { name: string }[] };
    return documents.map((d) => d.name.split('/').pop()!);
}

export interface LegacySurvey {
    id: string;
    adminCode: string;
    surveyorCode: string;
    name: string;
    postcode: string;
    lead: string;
}

/**
 * A survey as 1.0 creates it: the codes on the survey document, no membership
 * or deletion date, and a lead surveyor with a location.
 */
export async function seedLegacySurvey(survey: LegacySurvey): Promise<void> {
    const now = new Date();
    const base = { surveyId: survey.id, data: {}, createdAt: now, updatedAt: now };
    await writeDocument(`surveys/${survey.id}`, {
        adminCode: survey.adminCode,
        surveyorCode: survey.surveyorCode,
        name: survey.name,
        postcode: survey.postcode,
        date: null,
        startTime: null,
        endTime: null,
        sunsetTime: null,
        boundary: null,
        status: 'active',
        startWeather: null,
        endWeather: null,
        data: {},
        createdAt: now,
        updatedAt: now,
    });
    await writeDocument(`surveys/${survey.id}/locations/loc-1`, {
        ...base, id: 'loc-1', name: null, boundaryPosition: null,
        frontViewImage: null, equipmentImage: null, equipmentInformation: null, notes: null,
    });
    await writeDocument(`surveys/${survey.id}/surveyors/lead-1`, {
        ...base, id: 'lead-1', name: survey.lead, isLead: true, status: 'pending', locationId: 'loc-1',
    });
}

/**
 * Run one of the operator's migrations (firebase/admin) with `--apply`, against
 * the emulators only: the emulator hosts are set and credentials are dropped,
 * and the run is refused unless the tool reports the emulator as its target.
 */
export async function runMigration(name: string, ...args: string[]): Promise<string> {
    const env: NodeJS.ProcessEnv = {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        FIRESTORE_EMULATOR_HOST: FIRESTORE_HOST,
        FIREBASE_STORAGE_EMULATOR_HOST: STORAGE_HOST,
        GCLOUD_PROJECT: PROJECT_ID,
    };
    const child = spawn(process.execPath, [MIGRATE_CLI, name, '--project', PROJECT_ID, '--apply', ...args], { env });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    if (!output.includes(`(emulator ${FIRESTORE_HOST})`)) {
        throw new Error(`[e2e] The ${name} migration didn't target the emulator:\n${output}`);
    }
    if (code !== 0) throw new Error(`[e2e] The ${name} migration failed (${code}):\n${output}`);
    console.log(`[e2e] Ran the ${name} migration.`);
    return output;
}

/** Everything the operator runs at the switch-over, in the runbook's order (rules are loaded separately). */
export async function runSwitchOverMigrations(): Promise<void> {
    await runMigration('reconcile');
    await runMigration('strip-legacy-codes');
    await runMigration('legacy-flag', '--value', 'false');
}

/** Delete a survey the way another admin's phone would: its children, codes and membership records, then the survey. */
export async function deleteSurveyElsewhere(surveyId: string, codes: string[]): Promise<void> {
    for (const child of ['observations', 'surveyors', 'locations', 'joins', 'private']) {
        for (const id of await listIds(`surveys/${surveyId}/${child}`)) await deleteDocument(`surveys/${surveyId}/${child}/${id}`);
    }
    for (const code of codes) await deleteDocument(`joinCodes/${code}`);
    await deleteDocument(`surveys/${surveyId}`);
}

/** A survey document's fields as the owner sees them, or undefined. */
export async function surveyMembers(surveyId: string): Promise<{ memberUids: string[]; adminUids: string[] } | undefined> {
    const res = await fetch(`${DOCUMENTS}/surveys/${surveyId}`, { headers: ADMIN_HEADERS });
    if (res.status === 404) return undefined;
    const { fields = {} } = (await res.json()) as { fields?: Record<string, { arrayValue?: { values?: { stringValue: string }[] } }> };
    const list = (key: string) => (fields[key]?.arrayValue?.values ?? []).map((v) => v.stringValue);
    return { memberUids: list('memberUids'), adminUids: list('adminUids') };
}

/** Whether a document exists, read as the owner. */
export async function documentExists(docPath: string): Promise<boolean> {
    const res = await fetch(`${DOCUMENTS}/${docPath}`, { headers: ADMIN_HEADERS });
    return res.ok;
}
