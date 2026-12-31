import { readFileSync } from 'node:fs';

import { PROJECT_ID, STORAGE_BUCKET } from './emulators';

/**
 * Writes to the local emulators as their owner, bypassing the security rules:
 * data at rest that a test starts from (a survey another phone, 1.0 or the
 * operator left behind) rather than goes through the app to make.
 */

const HOST = process.env.FIREBASE_EMULATOR_HOST ?? '127.0.0.1';
export const FIRESTORE_HOST = `${HOST}:8080`;
export const STORAGE_HOST = `${HOST}:9199`;
const DOCUMENTS = `http://${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const ADMIN_HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

export type Plain = string | number | boolean | null | Date | Plain[] | { [key: string]: Plain };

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

export async function writeDocument(docPath: string, data: Record<string, Plain>): Promise<void> {
    const res = await fetch(`${DOCUMENTS}/${docPath}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ fields: encodeFields(data) }),
    });
    if (!res.ok) throw new Error(`[e2e] Couldn't write ${docPath}: ${res.status} ${await res.text()}`);
}

export async function deleteDocument(docPath: string): Promise<void> {
    const res = await fetch(`${DOCUMENTS}/${docPath}`, { method: 'DELETE', headers: ADMIN_HEADERS });
    if (!res.ok && res.status !== 404) throw new Error(`[e2e] Couldn't delete ${docPath}: ${res.status} ${await res.text()}`);
}

/** A document as the Firestore REST API returns it (typed values), or undefined. */
export type RawDocument = { name: string; fields?: Record<string, Record<string, unknown>> };

export async function readDocument(docPath: string): Promise<RawDocument | undefined> {
    const res = await fetch(`${DOCUMENTS}/${docPath}`, { headers: ADMIN_HEADERS });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`[e2e] Couldn't read ${docPath}: ${res.status} ${await res.text()}`);
    return (await res.json()) as RawDocument;
}

export async function listDocuments(collectionPath: string): Promise<RawDocument[]> {
    const res = await fetch(`${DOCUMENTS}/${collectionPath}?pageSize=300`, { headers: ADMIN_HEADERS });
    if (!res.ok) throw new Error(`[e2e] Couldn't list ${collectionPath}: ${res.status} ${await res.text()}`);
    return ((await res.json()) as { documents?: RawDocument[] }).documents ?? [];
}

export async function listIds(collectionPath: string): Promise<string[]> {
    return (await listDocuments(collectionPath)).map((d) => d.name.split('/').pop()!);
}

/** The ids of a document's subcollections. */
export async function listCollectionIds(docPath: string): Promise<string[]> {
    const res = await fetch(`${DOCUMENTS}/${docPath}:listCollectionIds`, {
        method: 'POST',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ pageSize: 100 }),
    });
    if (!res.ok) throw new Error(`[e2e] Couldn't list the collections of ${docPath}: ${res.status} ${await res.text()}`);
    return ((await res.json()) as { collectionIds?: string[] }).collectionIds ?? [];
}

/** Upload a file to the Storage emulator, the way the app's SDK does. */
export async function uploadObject(name: string, file: string, contentType: string): Promise<void> {
    const url = `http://${STORAGE_HOST}/v0/b/${STORAGE_BUCKET}/o?name=${encodeURIComponent(name)}&uploadType=media`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer owner', 'Content-Type': contentType },
        body: readFileSync(file),
    });
    if (!res.ok) throw new Error(`[e2e] Couldn't upload ${name}: ${res.status} ${await res.text()}`);
}
