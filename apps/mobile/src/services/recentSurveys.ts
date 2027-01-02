import AsyncStorage from "@react-native-async-storage/async-storage";
import { SURVEY_RETENTION_DAYS, type Survey } from "@bapp/domain";

export type RecentRole = "admin" | "surveyor";

export interface RecentSurvey {
    surveyId: string;
    role: RecentRole;
    name: string | null;
    postcode: string | null;
    surveyorId?: string;
    surveyCreatedAt: string;
    lastOpenedAt: string;
    /** When the survey is deleted automatically (absent for entries written by 1.0). */
    expiresAt?: string;
    /**
     * This device is a member of the survey. Entries written by 1.0 (which had
     * no membership) lack it until the device adopts the survey.
     */
    adopted?: boolean;
    /** Shared by visits to the same site. */
    projectId?: string | null;
    /** As last seen on this device. Absent for entries saved before visits. */
    surveyDate?: string | null;
    startTime?: string | null;
}

export const RECENT_SURVEYS_KEY = "bapp.recentSurveys.v1";
/** For entries without a deletion date (written by 1.0): the retention period. */
export const RECENT_SURVEY_LIFETIME_DAYS = SURVEY_RETENTION_DAYS;
const DAY_MS = 24 * 60 * 60 * 1000;

const sameEntry = (a: Pick<RecentSurvey, "surveyId" | "role">, b: Pick<RecentSurvey, "surveyId" | "role">) =>
    a.surveyId === b.surveyId && a.role === b.role;

const byLastOpened = (a: RecentSurvey, b: RecentSurvey) => b.lastOpenedAt.localeCompare(a.lastOpenedAt);

export function upsertRecent(list: RecentSurvey[], entry: RecentSurvey): RecentSurvey[] {
    const existing = list.find((e) => sameEntry(e, entry));
    const merged = {
        ...entry,
        surveyorId: entry.surveyorId ?? existing?.surveyorId,
        adopted: entry.adopted ?? existing?.adopted,
    };
    return [merged, ...list.filter((e) => !sameEntry(e, entry))].sort(byLastOpened);
}

export function removeRecent(list: RecentSurvey[], key: Pick<RecentSurvey, "surveyId" | "role">): RecentSurvey[] {
    return list.filter((e) => !sameEntry(e, key));
}

export function pruneExpired(list: RecentSurvey[], now: Date): RecentSurvey[] {
    const cutoff = now.getTime() - RECENT_SURVEY_LIFETIME_DAYS * DAY_MS;
    return list.filter((e) => (e.expiresAt
        ? new Date(e.expiresAt).getTime() > now.getTime()
        : new Date(e.surveyCreatedAt).getTime() >= cutoff));
}

function isRecentSurvey(value: unknown): value is RecentSurvey {
    const v = value as RecentSurvey;
    return !!v && typeof v.surveyId === "string" && (v.role === "admin" || v.role === "surveyor")
        && typeof v.surveyCreatedAt === "string" && typeof v.lastOpenedAt === "string";
}

async function read(): Promise<RecentSurvey[]> {
    try {
        const raw = await AsyncStorage.getItem(RECENT_SURVEYS_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter(isRecentSurvey) : [];
    } catch (e) {
        console.error("Failed to read recent surveys", e);
        return [];
    }
}

async function write(list: RecentSurvey[]): Promise<void> {
    try {
        await AsyncStorage.setItem(RECENT_SURVEYS_KEY, JSON.stringify(list));
    } catch (e) {
        console.error("Failed to save recent surveys", e);
    }
}

// Every change reads the list, changes it and writes it back. Run them one at a
// time: otherwise one started before another finishes (opening or adopting a
// survey records it in the background) writes back its older copy, and e.g. a
// survey just removed reappears.
let queue: Promise<unknown> = Promise.resolve();

function exclusive<T>(change: () => Promise<T>): Promise<T> {
    const run = queue.then(change, change);
    queue = run.catch(() => undefined);
    return run;
}

/** Resolves once every change queued so far has been saved (tests wait on it between cases). */
export async function recentSurveysSettled(): Promise<void> {
    for (let seen = queue; ; seen = queue) {
        await seen;
        if (seen === queue) return;
    }
}

/** Apply `change` to the stored list and save the result. */
function update(change: (list: RecentSurvey[]) => RecentSurvey[]): Promise<RecentSurvey[]> {
    return exclusive(async () => {
        const stored = await read();
        const next = change(stored);
        await write(next);
        return next;
    });
}

export function loadRecentSurveys(now: Date = new Date()): Promise<RecentSurvey[]> {
    return exclusive(async () => {
        const stored = await read();
        const kept = pruneExpired(stored, now).sort(byLastOpened);
        if (kept.length !== stored.length) await write(kept);
        return kept;
    });
}

const surveyFields = (survey: Survey) => ({
    name: survey.name,
    postcode: survey.postcode,
    surveyCreatedAt: survey.createdAt.toISOString(),
    expiresAt: survey.expiresAt?.toISOString(),
    projectId: survey.projectId,
    surveyDate: survey.date?.toISOString() ?? null,
    startTime: survey.startTime?.toISOString() ?? null,
});

export const toRecentSurvey = (survey: Survey, role: RecentRole, now: Date = new Date()): RecentSurvey => ({
    surveyId: survey.id,
    role,
    lastOpenedAt: now.toISOString(),
    ...surveyFields(survey),
});

export async function recordRecentSurvey(
    survey: Survey,
    role: RecentRole,
    surveyorId?: string,
    now: Date = new Date(),
    { adopted = true }: { adopted?: boolean } = {},
): Promise<void> {
    try {
        await update((list) => upsertRecent(list, {
            ...toRecentSurvey(survey, role, now),
            surveyorId,
            adopted,
        }));
    } catch (e) {
        console.error("Failed to record recent survey", e);
    }
}

/** Update a listed survey's details without counting it as opened. */
export async function refreshRecentSurvey(survey: Survey): Promise<void> {
    await update((list) => list.map((e) => (e.surveyId === survey.id ? { ...e, ...surveyFields(survey) } : e)));
}

/** Entries this device hasn't adopted yet (written by 1.0). */
export async function unadoptedRecentSurveys(): Promise<RecentSurvey[]> {
    return (await loadRecentSurveys()).filter((e) => !e.adopted);
}

export async function markAdopted(surveyId: string, role: RecentRole): Promise<void> {
    await update((list) => list.map((e) => (sameEntry(e, { surveyId, role }) ? { ...e, adopted: true } : e)));
}

export async function forgetRecentSurvey(surveyId: string, role: RecentRole): Promise<void> {
    await update((list) => removeRecent(list, { surveyId, role }));
}
