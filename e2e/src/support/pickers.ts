import { $, driver } from '@wdio/globals';

import { tap } from './actions';
import { byTestId } from './selectors';

// The app's date/time fields open an inline iOS spinner (UIDatePicker). Typing
// into a picker wheel is unreliable, so each wheel is stepped one item at a
// time until it shows the target value.
const WHEELS = {
    year: 'value MATCHES "[0-9]{4}"',
    hour: 'value CONTAINS "clock"',
    minute: 'value CONTAINS "minute"',
} as const;

const wheel = (kind: keyof typeof WHEELS) =>
    $(`-ios predicate string:type == "XCUIElementTypePickerWheel" AND ${WHEELS[kind]}`);

async function stepWheel(kind: keyof typeof WHEELS, target: number, size: number): Promise<void> {
    for (let step = 0; step <= Math.min(size, 60); step++) {
        const element = await wheel(kind);
        const current = parseInt((await element.getAttribute('value')) ?? '', 10);
        if (current === target) return;
        const forward = (target - current + size) % size;
        await driver.execute('mobile: selectPickerWheelValue', {
            elementId: await element.elementId,
            order: forward <= size / 2 ? 'next' : 'previous',
            offset: 0.15,
        });
    }
    throw new Error(`Could not move the ${kind} picker wheel to ${target}`);
}

function assertIOS(): void {
    if (!driver.isIOS) {
        throw new Error('Date/time picker steps are only implemented for iOS so far');
    }
}

/**
 * Opens a date field (which seeds it with today), moves the year wheel forward
 * by `yearsAhead`, closes it, and returns the date shown in the field.
 */
export async function pickDateYearsAhead(testId: string, yearsAhead: number): Promise<string> {
    assertIOS();
    const field = byTestId(testId);
    await tap(field);
    const year = new Date().getFullYear();
    await stepWheel('year', year + yearsAhead, 10000);
    await tap(field);
    return ((await field.getAttribute('label')) ?? '').trim();
}

/** Opens a time field, sets it to `HH:MM` (24-hour), closes it, and returns the shown value. */
export async function pickTime(testId: string, time: string): Promise<string> {
    assertIOS();
    const [hours, minutes] = time.split(':').map(Number);
    const field = byTestId(testId);
    await tap(field);
    await stepWheel('hour', hours, 24);
    await stepWheel('minute', minutes, 60);
    await tap(field);
    return ((await field.getAttribute('label')) ?? '').trim();
}
