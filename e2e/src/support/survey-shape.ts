import { expect } from '@wdio/globals';

import { PROJECT_ID, surveyByAdminCode, waitForSurveyToSync } from './emulators';
import { listCollectionIds, listDocuments, readDocument, type RawDocument } from './owner-writes';
import { seedSurvey } from './seed';
import { state } from './world';

/**
 * Checks the seeder (seed.ts) hasn't drifted from the app: the documents a
 * survey set up through the app leaves in Firestore must have the same paths,
 * field names and value types as a seeded one. Values may differ.
 */

const FIRESTORE = `http://${process.env.FIREBASE_EMULATOR_HOST ?? '127.0.0.1'}:8080`;
const DOCUMENTS_ROOT = `projects/${PROJECT_ID}/databases/(default)/documents/`;

type Shape = string | { [field: string]: Shape };

function valueShape(value: Record<string, unknown>): Shape {
    const [kind] = Object.keys(value);
    if (kind === 'mapValue') return fieldsShape((value.mapValue as RawDocument).fields);
    if (kind === 'arrayValue') {
        const values = (value.arrayValue as { values?: Record<string, unknown>[] }).values ?? [];
        const kinds = [...new Set(values.map((v) => JSON.stringify(valueShape(v))))].sort();
        return `array of ${kinds.join(' | ') || 'nothing'}`;
    }
    return kind.replace(/Value$/, '');
}

function fieldsShape(fields: RawDocument['fields'] = {}): { [field: string]: Shape } {
    return Object.fromEntries(Object.keys(fields).sort().map((key) => [key, valueShape(fields[key])]));
}

/** Every document under a survey (and its join codes), by a path with the ids generalised. */
export async function surveyShape(surveyId: string): Promise<Record<string, Shape[]>> {
    const shapes: Record<string, Set<string>> = {};
    const add = (key: string, doc: RawDocument) => (shapes[key] ??= new Set()).add(JSON.stringify(fieldsShape(doc.fields)));

    const walk = async (docPath: string, key: string) => {
        for (const collection of await listCollectionIds(docPath)) {
            for (const doc of await listDocuments(`${docPath}/${collection}`)) {
                const id = doc.name.split('/').pop()!;
                const childKey = `${key}/${collection}/${collection === 'private' ? id : '{id}'}`;
                add(childKey, doc);
                await walk(`${docPath}/${collection}/${id}`, childKey);
            }
        }
    };
    const survey = await readDocument(`surveys/${surveyId}`);
    if (!survey) throw new Error(`[e2e] No survey ${surveyId} in the Firestore emulator`);
    add('surveys/{sid}', survey);
    await walk(`surveys/${surveyId}`, 'surveys/{sid}');

    for (const code of await joinCodesFor(surveyId)) {
        add(`joinCodes/{${code.fields?.role?.stringValue}}`, code);
    }
    return Object.fromEntries(Object.keys(shapes).sort().map((key) => [key, [...shapes[key]].map((s) => JSON.parse(s) as Shape)]));
}

async function joinCodesFor(surveyId: string): Promise<RawDocument[]> {
    const res = await fetch(`${FIRESTORE}/v1/${DOCUMENTS_ROOT.slice(0, -1)}:runQuery`, {
        method: 'POST',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({
            structuredQuery: {
                from: [{ collectionId: 'joinCodes' }],
                where: { fieldFilter: { field: { fieldPath: 'surveyId' }, op: 'EQUAL', value: { stringValue: surveyId } } },
            },
        }),
    });
    if (!res.ok) throw new Error(`[e2e] Couldn't query joinCodes: ${res.status} ${await res.text()}`);
    return ((await res.json()) as { document?: RawDocument }[]).flatMap((row) => (row.document ? [row.document] : []));
}

/**
 * Compare the survey this scenario set up through the app with one seeded
 * the same way (schedule and boundary as the scenario had them).
 */
export async function expectSameShapeAsSeeded(): Promise<void> {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    await waitForSurveyToSync(state.adminCode);
    const app = await surveyByAdminCode(state.adminCode);
    const seeded = await seedSurvey(
        {
            name: 'Seeded',
            postcode: 'SW1A 1AA',
            lead: 'Seeded lead',
            boundary: state.hasBoundary,
            schedule: state.surveyDate ? { start: '20:00', sunset: '20:30', end: '23:00' } : undefined,
        },
        { forScenario: false },
    );
    expect(await surveyShape(seeded.id)).toEqual(await surveyShape(app.id));
}
