import type { Survey } from "@bapp/domain";
import { toRecentSurvey, type RecentSurvey } from "@services/recentSurveys";
import { formatDate, formatTime } from "@utils/dateTimeUtils";

export interface VisitGroup {
    key: string;
    /** The visit opened most recently, which names the group. */
    latest: RecentSurvey;
    visits: RecentSurvey[];
}

export const surveyLabel = (survey: Pick<RecentSurvey, "name" | "postcode">) =>
    [survey.name?.trim() || "Untitled survey", survey.postcode?.trim()].filter(Boolean).join(" - ");

const baseLabel = ({ surveyDate, startTime, surveyCreatedAt }: RecentSurvey): string => {
    if (!surveyDate) return `No date yet, added ${formatDate(new Date(surveyCreatedAt))}`;
    const date = formatDate(new Date(surveyDate));
    return startTime ? `${date}, ${formatTime(new Date(startTime))}` : date;
};

/**
 * The date and start time that tell this visit from others at the same site.
 * Visits that would still read the same as another in `all` also show when they
 * were created. Null if unknown: the entry was saved before dates were kept.
 */
export function visitLabel(survey: RecentSurvey, all: RecentSurvey[]): string | null {
    if (survey.surveyDate === undefined) return null;
    const label = baseLabel(survey);
    const ambiguous = all.some((other) => other.surveyId !== survey.surveyId
        && other.role === survey.role
        && other.surveyDate !== undefined
        && surveyLabel(other) === surveyLabel(survey)
        && baseLabel(other) === label);
    if (!ambiguous) return label;
    const created = new Date(survey.surveyCreatedAt);
    const time = formatTime(created);
    return survey.surveyDate ? `${label}, added ${formatDate(created)}, ${time}` : `${label}, ${time}`;
}

/** The survey and its visit date, for text that isn't under the site's heading. */
export const fullLabel = (survey: RecentSurvey, all: RecentSurvey[]) =>
    [surveyLabel(survey), visitLabel(survey, all)].filter(Boolean).join(", ");

export const openFailedMessage = (survey: RecentSurvey, all: RecentSurvey[]) =>
    `We couldn't open ${fullLabel(survey, all)}. It may have expired or been deleted, or you may be offline.`;

const visitTime = ({ surveyDate, startTime }: RecentSurvey): number => {
    if (!surveyDate) return -Infinity;
    const date = new Date(surveyDate);
    const start = startTime ? new Date(startTime) : null;
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), start?.getHours() ?? 0, start?.getMinutes() ?? 0).getTime();
};

/** Newest first, with undated visits last. */
const byVisitDate = (a: RecentSurvey, b: RecentSurvey) => {
    const [timeA, timeB] = [visitTime(a), visitTime(b)];
    return timeA === timeB ? b.surveyCreatedAt.localeCompare(a.surveyCreatedAt) : timeB - timeA;
};

/** One role's surveys, most recently opened first, as sites with their visits. */
export function groupVisits(surveys: RecentSurvey[]): VisitGroup[] {
    const groups = new Map<string, RecentSurvey[]>();
    for (const survey of surveys) {
        const key = survey.projectId ?? survey.surveyId;
        groups.set(key, [...(groups.get(key) ?? []), survey]);
    }
    return [...groups].map(([key, visits]) => ({ key, latest: visits[0], visits: [...visits].sort(byVisitDate) }));
}

/** Oldest first, with undated visits still last. */
const chronological = (a: RecentSurvey, b: RecentSurvey) =>
    Number(!a.surveyDate) - Number(!b.surveyDate) || byVisitDate(b, a);

/** This survey, then the other visits to its site this device has opened as admin, in date order. */
export function adminVisitsOf(survey: Survey, recent: RecentSurvey[]): RecentSurvey[] {
    const others = recent.filter((e) => e.role === "admin" && !!survey.projectId
        && e.projectId === survey.projectId && e.surveyId !== survey.id);
    return [toRecentSurvey(survey, "admin"), ...others.sort(chronological)];
}
