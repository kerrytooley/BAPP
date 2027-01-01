import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';

import { readDocument, uploadObject, writeDocument, type Plain } from './owner-writes';
import { state } from './world';

/**
 * Surveys written straight into the emulators, shaped as 1.1 leaves them once
 * an admin has finished setting one up. Most scenarios start from such a
 * survey; setting it up through the app takes over ten seconds per scenario.
 * The app's own setup stays covered by create-survey, the boundary upload in
 * media-upload and a few connection scenarios, which also check that the
 * documents the app writes have the same shape as these
 * (see expectSameShapeAsSeeded in survey-shape.ts).
 */

const RETENTION_DAYS = 180;
const TERMS_VERSION = 'draft-1';
const CODE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const AUTO_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const BOUNDARY_FIXTURE = path.resolve(__dirname, '../../fixtures/boundary.png');

export interface SeededSchedule {
    start: string;
    sunset: string;
    end: string;
}

export interface SeededSurveySetup {
    name: string;
    postcode: string;
    lead: string;
    /** The other surveyors, in order. */
    team?: string[];
    /** Scheduled a year from today, at these local `HH:MM` times. */
    schedule?: SeededSchedule;
    /** With the fixture red line boundary in Storage and every surveyor pinned on it. */
    boundary?: boolean;
    /** The exact site, as marked on the map. */
    sitePin?: { latitude: number; longitude: number };
    /** Shared by every visit to the same site. */
    projectId?: string;
}

export interface SeededSurvey {
    id: string;
    projectId: string;
    adminCode: string;
    surveyorCode: string;
}

const randomString = (alphabet: string, length: number) =>
    Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join('');

/** As firebase-survey-repository's surveyIdFor: sha256(uid/nonce), first 32 hex characters. */
const surveyIdFor = (uid: string, nonce: string) => createHash('sha256').update(`${uid}/${nonce}`).digest('hex').slice(0, 32);

/** `date` at the local time `HH:MM`, as the app's time pickers record it. */
function atLocalTime(date: Date, time: string): Date {
    const [hours, minutes] = time.split(':').map(Number);
    const moment = new Date(date);
    moment.setHours(hours, minutes, 0, 0);
    return moment;
}

/** As the app shows a date (formatDate in apps/mobile/src/utils/dateTimeUtils.ts). */
const formatDate = (date: Date) =>
    new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);

/** Whether surveys still carry their codes as fields (config/flags.legacyCodes, on unless switched over). */
async function legacyCodesOn(): Promise<boolean> {
    const flags = await readDocument('config/flags');
    return flags?.fields?.legacyCodes?.booleanValue !== false;
}

/**
 * Write a survey as an admin's phone would leave it after setup: the survey,
 * its codes and join codes, and the surveyors (pinned on the boundary, if
 * there is one). Unless `forScenario` is false, fills in the scenario state
 * as the app-driven setup does.
 */
export async function seedSurvey(setup: SeededSurveySetup, { forScenario = true } = {}): Promise<SeededSurvey> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const creator = randomString(AUTO_ID_ALPHABET, 28);
    const sidNonce = randomBytes(16).toString('hex');
    const id = surveyIdFor(creator, sidNonce);
    const adminCode = randomString(CODE_ALPHABET, 6);
    let surveyorCode = randomString(CODE_ALPHABET, 6);
    while (surveyorCode === adminCode) surveyorCode = randomString(CODE_ALPHABET, 6);
    const codes = { adminCode, surveyorCode };
    const projectId = setup.projectId ?? randomString(AUTO_ID_ALPHABET, 20);

    let schedule: Record<string, Date | null> = { date: null, startTime: null, sunsetTime: null, endTime: null };
    if (setup.schedule) {
        const date = new Date(now);
        date.setFullYear(date.getFullYear() + 1);
        schedule = {
            date,
            startTime: atLocalTime(date, setup.schedule.start),
            sunsetTime: atLocalTime(date, setup.schedule.sunset),
            endTime: atLocalTime(date, setup.schedule.end),
        };
    }

    let boundary: Plain = null;
    const surveyors = [setup.lead, ...(setup.team ?? [])].map((name) => ({
        id: randomString(AUTO_ID_ALPHABET, 20), name, locationId: null as string | null,
    }));
    const child = { surveyId: id, data: {}, expiresAt, createdAt: now, updatedAt: now };
    if (setup.boundary) {
        const ref = `surveys/${id}/boundary/${randomUUID().toUpperCase()}.png`;
        await uploadObject(ref, BOUNDARY_FIXTURE, 'image/png');
        boundary = { sourceRef: ref, renderRef: ref, status: 'ready', error: null };
        for (const [i, surveyor] of surveyors.entries()) {
            const locationId = randomString(AUTO_ID_ALPHABET, 20);
            surveyor.locationId = locationId;
            await writeDocument(`surveys/${id}/locations/${locationId}`, {
                ...child, id: locationId, name: null, notes: null, boundaryPosition: { x: 0.5 + i / 8, y: 0.5 },
                frontViewImage: null, equipmentImage: null, equipmentInformation: null,
            });
        }
    }

    await writeDocument(`surveys/${id}`, {
        name: setup.name,
        postcode: setup.postcode,
        sitePin: setup.sitePin ?? null,
        projectId,
        ...schedule,
        boundary,
        status: 'draft',
        startWeather: null,
        endWeather: null,
        data: {},
        memberUids: [creator],
        adminUids: [creator],
        createdBy: creator,
        sidNonce,
        expiresAt,
        termsAcceptedAt: now,
        termsVersion: TERMS_VERSION,
        createdAt: now,
        updatedAt: now,
        ...((await legacyCodesOn()) ? codes : {}),
    });
    await writeDocument(`surveys/${id}/private/codes`, { ...codes, expiresAt });
    await writeDocument(`joinCodes/${adminCode}`, { surveyId: id, role: 'admin', expiresAt });
    await writeDocument(`joinCodes/${surveyorCode}`, { surveyId: id, role: 'surveyor', expiresAt });
    for (const [i, surveyor] of surveyors.entries()) {
        await writeDocument(`surveys/${id}/surveyors/${surveyor.id}`, {
            ...child, ...surveyor, isLead: i === 0, status: 'pending',
        });
    }

    if (!forScenario) return { id, projectId, adminCode, surveyorCode };
    Object.assign(state, {
        surveyDate: schedule.date ? formatDate(schedule.date) : undefined,
        adminCode,
        surveyCode: surveyorCode,
        surveyName: setup.name,
        postcode: setup.postcode,
        lead: setup.lead,
        hasBoundary: !!setup.boundary,
    });
    return { id, projectId, adminCode, surveyorCode };
}
