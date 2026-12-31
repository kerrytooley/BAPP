import { getTimes } from "suncalc";
import { isBlank, validatePostcode, type Coordinates } from "@bapp/domain";
import outcodes from "../data/outcodes.json";

export type SurveyType = "dusk" | "dawn";

export interface SurveyTimes {
    start: Date;
    sun: Date;
    end: Date;
}

export const sunEvent = (type: SurveyType) => (type === "dusk" ? "sunset" : "sunrise");

const DAY_MINUTES = 24 * 60;
const START_BEFORE = { dusk: 15, dawn: 90 };
const END_AFTER = { dusk: 90, dawn: 15 };

const minutesOfDay = (time: Date) => time.getHours() * 60 + time.getMinutes();

/** The rough centre of a full postcode's area, or null outside Great Britain. */
export function locatePostcodeArea(postcode: string): Coordinates | null {
    if (isBlank(postcode) || validatePostcode(postcode)) return null;
    const outcode = postcode.replace(/\s/g, "").toUpperCase().slice(0, -3);
    const centre = (outcodes as Record<string, number[]>)[outcode];
    return centre ? { latitude: centre[0], longitude: centre[1] } : null;
}

/** UK clock time, whatever time zone the phone is in, to the nearest minute. */
function ukMinutesOfDay(moment: Date): number {
    const rounded = new Date(Math.round(moment.getTime() / 60000) * 60000);
    const [hours, minutes] = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).format(rounded).split(":").map(Number);
    return (hours % 24) * 60 + minutes;
}

/**
 * Suggested times for a survey, calculated on the device for the site pin, or
 * failing that the postcode's area. Null when the date is missing, or there is
 * no pin and the postcode isn't in the bundled (Great Britain) data.
 * Like the time pickers, each result is only meaningful as a time of day.
 */
export function calculateSurveyTimes(
    type: SurveyType,
    postcode: string,
    date: Date | undefined,
    pin: Coordinates | null = null,
): SurveyTimes | null {
    const place = pin ?? locatePostcodeArea(postcode);
    if (!place || !date) return null;
    const [year, month, day] = [date.getFullYear(), date.getMonth(), date.getDate()];
    const moment = getTimes(new Date(Date.UTC(year, month, day, 12)), place.latitude, place.longitude)[sunEvent(type)];
    if (!moment) return null;
    const sun = ukMinutesOfDay(moment);
    const at = (minutes: number) => {
        const time = (minutes + DAY_MINUTES) % DAY_MINUTES;
        return new Date(year, month, day, Math.floor(time / 60), time % 60);
    };
    return { start: at(sun - START_BEFORE[type]), sun: at(sun), end: at(sun + END_AFTER[type]) };
}

/** The type isn't stored: a saved time before noon must be a sunrise. */
export function surveyTypeOf(sunTime: Date | null | undefined): SurveyType | undefined {
    if (!sunTime) return undefined;
    return sunTime.getHours() < 12 ? "dawn" : "dusk";
}

export const sameTimeOfDay = (a: Date, b: Date) => minutesOfDay(a) === minutesOfDay(b);

function duration(minutes: number): string {
    if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ""}`;
}

/** e.g. "15 minutes before sunset", reading times either side of midnight as the same night. */
export function describeOffset(type: SurveyType, time: Date | undefined, sunTime: Date | undefined): string | null {
    if (!time || !sunTime) return null;
    const after = (minutesOfDay(time) - minutesOfDay(sunTime) + DAY_MINUTES) % DAY_MINUTES;
    if (after === 0) return `At ${sunEvent(type)}`;
    return after <= DAY_MINUTES / 2
        ? `${duration(after)} after ${sunEvent(type)}`
        : `${duration(DAY_MINUTES - after)} before ${sunEvent(type)}`;
}
