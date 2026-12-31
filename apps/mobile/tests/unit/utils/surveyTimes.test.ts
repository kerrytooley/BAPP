import { calculateSurveyTimes, describeOffset, surveyTypeOf } from '@utils/surveyTimes';

const at = (hours: number, minutes = 0) => new Date(2026, 5, 21, hours, minutes);
const minutes = (time: Date) => time.getHours() * 60 + time.getMinutes();
const clock = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
};

describe('calculateSurveyTimes', () => {
    // Expected UK clock times are from sunrise-sunset.org.
    it.each([
        ['London at midsummer', 'SW1A 1AA', new Date(2026, 5, 21), '04:43', '21:22'],
        ['London at midwinter', 'SW1A 1AA', new Date(2026, 11, 21), '08:04', '15:54'],
        ['the day the clocks go forward', 'SW1A 1AA', new Date(2026, 2, 29), '06:42', '19:28'],
        ['the day the clocks go back', 'SW1A 1AA', new Date(2026, 9, 25), '06:42', '16:47'],
        ['Shetland at midsummer', 'ZE1 0AA', new Date(2026, 5, 21), '03:38', '22:34'],
    ])('gives UK clock times for %s', (_name, postcode, date, sunrise, sunset) => {
        const dawn = calculateSurveyTimes('dawn', postcode, date)!;
        const dusk = calculateSurveyTimes('dusk', postcode, date)!;
        expect(Math.abs(minutes(dawn.sun) - clock(sunrise))).toBeLessThanOrEqual(1);
        expect(Math.abs(minutes(dusk.sun) - clock(sunset))).toBeLessThanOrEqual(1);
    });

    it('starts dusk 15 minutes before sunset and ends 1.5 hours after, past midnight if need be', () => {
        const { start, sun, end } = calculateSurveyTimes('dusk', 'ZE1 0AA', at(12))!;
        expect(minutes(sun) - minutes(start)).toBe(15);
        expect(end.getHours()).toBe(0);
        expect(minutes(end) + 24 * 60 - minutes(sun)).toBe(90);
    });

    it('starts dawn 1.5 hours before sunrise and ends 15 minutes after', () => {
        const { start, sun, end } = calculateSurveyTimes('dawn', 'SW1A 1AA', at(12))!;
        expect(minutes(sun) - minutes(start)).toBe(90);
        expect(minutes(end) - minutes(sun)).toBe(15);
    });

    it('reads postcodes in any case, with or without a space', () => {
        const expected = calculateSurveyTimes('dusk', 'SW1A 1AA', at(12));
        expect(expected).not.toBeNull();
        expect(calculateSurveyTimes('dusk', ' sw1a1aa ', at(12))).toEqual(expected);
    });

    it.each(['', 'SW1A', 'BT1 1AA', 'JE2 3AB', 'ZZ9 9ZZ'])('gives nothing for the postcode "%s"', (postcode) => {
        expect(calculateSurveyTimes('dusk', postcode, at(12))).toBeNull();
    });

    it("uses the site pin over the postcode's area", () => {
        const lizard = { latitude: 49.96, longitude: -5.2 };
        const pinned = calculateSurveyTimes('dusk', 'SW1A 1AA', at(12), lizard)!;
        const byPostcode = calculateSurveyTimes('dusk', 'SW1A 1AA', at(12))!;
        expect(minutes(pinned.sun) - minutes(byPostcode.sun)).toBeGreaterThan(5);
    });

    it('covers Northern Ireland once there is a pin', () => {
        const belfast = { latitude: 54.597, longitude: -5.93 };
        const { sun } = calculateSurveyTimes('dusk', 'BT1 1AA', at(12), belfast)!;
        // sunrise-sunset.org: 22:04.
        expect(Math.abs(minutes(sun) - clock('22:04'))).toBeLessThanOrEqual(1);
    });

    it('gives nothing without a date', () => {
        expect(calculateSurveyTimes('dusk', 'SW1A 1AA', undefined)).toBeNull();
    });
});

describe('describeOffset', () => {
    it.each([
        ['dusk', at(20, 45), at(21), '15 minutes before sunset'],
        ['dusk', at(20, 59), at(21), '1 minute before sunset'],
        ['dusk', at(21), at(21), 'At sunset'],
        ['dusk', at(22), at(21), '1 hr after sunset'],
        ['dusk', at(0, 4), at(22, 34), '1 hr 30 min after sunset'],
        ['dawn', at(23, 30), at(0, 30), '1 hr before sunrise'],
        ['dawn', at(5, 15), at(5), '15 minutes after sunrise'],
    ] as const)('%s: describes %s against %s as "%s"', (type, time, sun, text) => {
        expect(describeOffset(type, time, sun)).toBe(text);
    });

    it('says nothing until both times are set', () => {
        expect(describeOffset('dusk', undefined, at(21))).toBeNull();
        expect(describeOffset('dusk', at(21), undefined)).toBeNull();
    });
});

it('works out the survey type from a saved sunrise or sunset', () => {
    expect(surveyTypeOf(at(4, 43))).toBe('dawn');
    expect(surveyTypeOf(at(15, 54))).toBe('dusk');
    expect(surveyTypeOf(null)).toBeUndefined();
});
