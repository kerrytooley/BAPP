import { spawn } from 'node:child_process';
import path from 'node:path';

import { PROJECT_ID } from './emulators';
import { FIRESTORE_HOST, STORAGE_HOST, deleteDocument, listIds, readDocument, writeDocument } from './owner-writes';

/**
 * Helpers for the membership rollout journey: surveys shaped like 1.0 made
 * them, the operator's migrations, and changes made "on another phone".
 * Everything goes to the local emulators only.
 */

const MIGRATE_CLI = path.resolve(__dirname, '../../../firebase/admin/src/cli.mjs');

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
    const doc = await readDocument(`surveys/${surveyId}`);
    if (!doc) return undefined;
    const fields = (doc.fields ?? {}) as Record<string, { arrayValue?: { values?: { stringValue: string }[] } }>;
    const list = (key: string) => (fields[key]?.arrayValue?.values ?? []).map((v) => v.stringValue);
    return { memberUids: list('memberUids'), adminUids: list('adminUids') };
}

/** Whether a document exists, read as the owner. */
export async function documentExists(docPath: string): Promise<boolean> {
    return (await readDocument(docPath)) !== undefined;
}
