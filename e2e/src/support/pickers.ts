import { $, $$, driver } from '@wdio/globals';
import type { ChainablePromiseElement } from 'webdriverio';

import { tap } from './actions';
import { byTestId } from './selectors';

// The app's date/time fields use a spinner picker: inline wheels (UIDatePicker)
// on iOS, and a dialog of NumberPickers on Android. Wheels are stepped one
// item at a time until they show the target value, except Android times,
// which are typed (see typeAndroidTime).
const IOS_WHEELS = {
    year: 'value MATCHES "[0-9]{4}"',
    hour: 'value CONTAINS "clock"',
    minute: 'value CONTAINS "minute"',
} as const;

type Wheel = keyof typeof IOS_WHEELS;

const iosWheel = (kind: Wheel) =>
    $(`-ios predicate string:type == "XCUIElementTypePickerWheel" AND ${IOS_WHEELS[kind]}`);

// Android shows month/day/year in locale order, so the year is found by its
// four digits; the 24-hour time picker is always hours then minutes.
const ANDROID_WHEELS: Record<Wheel, string> = {
    year: '//android.widget.NumberPicker[android.widget.EditText[string-length(@text)=4]]',
    hour: '//android.widget.TimePicker//android.widget.NumberPicker[1]',
    minute: '//android.widget.TimePicker//android.widget.NumberPicker[2]',
};

async function readWheel(kind: Wheel): Promise<number> {
    const text = driver.isIOS
        ? await iosWheel(kind).getAttribute('value')
        : await $(`${ANDROID_WHEELS[kind]}/android.widget.EditText`).getText();
    return parseInt(text ?? '', 10);
}

/**
 * Taps the centre of an Android element with `adb shell input tap`. The date
 * and time dialogs ignore touches injected by UiAutomator2 (element clicks,
 * `clickGesture` and W3C actions) on Expo SDK 58 builds, but take shell taps.
 * Needs the Appium server's relaxed security, which wdio.shared.conf.ts sets.
 */
async function shellTap(element: ChainablePromiseElement | WebdriverIO.Element): Promise<void> {
    const { x, y, width, height } = await driver.getElementRect(await element.elementId);
    await driver.execute('mobile: shell', {
        command: 'input',
        args: ['tap', String(Math.round(x + width / 2)), String(Math.round(y + height / 2))],
    });
}

async function stepWheelOnce(kind: Wheel, forward: boolean): Promise<void> {
    if (driver.isIOS) {
        await driver.execute('mobile: selectPickerWheelValue', {
            elementId: await iosWheel(kind).elementId,
            order: forward ? 'next' : 'previous',
            offset: 0.15,
        });
        return;
    }
    // A NumberPicker shows its neighbours as buttons above and below the value;
    // tapping one scrolls the wheel by one item.
    const input = await $(`${ANDROID_WHEELS[kind]}/android.widget.EditText`);
    const inputY = (await input.getLocation()).y;
    for (const button of await $$(`${ANDROID_WHEELS[kind]}/android.widget.Button`)) {
        const below = (await button.getLocation()).y > inputY;
        if (below === forward) {
            await shellTap(button);
            return;
        }
    }
    throw new Error(`The ${kind} picker has no ${forward ? 'next' : 'previous'} value`);
}

async function stepWheel(kind: Wheel, target: number, size: number): Promise<void> {
    for (let step = 0; step <= Math.min(size, 60); step++) {
        const current = await readWheel(kind);
        if (current === target) return;
        const forward = (target - current + size) % size;
        await stepWheelOnce(kind, forward <= size / 2);
        // The Android wheel animates to its new value; reading it mid-scroll
        // still shows the old one, which would trigger an extra step.
        if (!driver.isIOS) {
            await driver
                .waitUntil(async () => (await readWheel(kind)) !== current, { timeout: 3000, interval: 100 })
                .catch(() => undefined);
        }
    }
    throw new Error(`Could not move the ${kind} picker wheel to ${target}`);
}

const KEYCODE_TAB = 61;
const KEYCODE_DEL = 67;
const KEYCODE_MOVE_END = 123;

async function replaceFocusedText(text: string): Promise<void> {
    await driver.pressKeyCode(KEYCODE_MOVE_END);
    for (let i = 0; i < 3; i++) await driver.pressKeyCode(KEYCODE_DEL);
    await driver.keys(text.split(''));
}

/**
 * Types the time into the Android dialog's wheels. Stepping them by tapping
 * is slow and the wheels intermittently stop responding after a few taps.
 * A wheel only takes a typed value when its text box loses focus, so the
 * text is typed with real key presses rather than set directly: Tab moves
 * focus from the hour box (via the minute wheel) to the minute box, and OK
 * clears focus from the minute box.
 */
async function typeAndroidTime(hours: string, minutes: string): Promise<void> {
    const hour = $(`${ANDROID_WHEELS.hour}/android.widget.EditText`);
    const minute = $(`${ANDROID_WHEELS.minute}/android.widget.EditText`);
    await hour.waitForDisplayed();
    await shellTap(hour);
    await driver.waitUntil(async () => (await hour.getAttribute('focused')) === 'true', {
        timeoutMsg: 'The hour wheel never took focus',
    });
    await replaceFocusedText(hours);
    for (let i = 0; i < 4 && (await minute.getAttribute('focused')) !== 'true'; i++) {
        await driver.pressKeyCode(KEYCODE_TAB);
    }
    if ((await minute.getAttribute('focused')) !== 'true') {
        throw new Error('Could not move focus to the minute wheel');
    }
    await replaceFocusedText(minutes);
}

/** Closes the picker: the field toggles the iOS wheels; Android has a dialog. */
async function closePicker(field: ReturnType<typeof byTestId>): Promise<void> {
    if (driver.isIOS) {
        await tap(field);
    } else {
        await tap($('//*[@resource-id="android:id/button1"]'));
    }
}

async function fieldValue(field: ReturnType<typeof byTestId>): Promise<string> {
    const value = driver.isIOS
        ? await field.getAttribute('label')
        : await field.$('.//android.widget.TextView').getText();
    return (value ?? '').trim();
}

/**
 * Opens a date field (which seeds it with today), moves the year forward by
 * `yearsAhead`, closes it, and returns the date shown in the field.
 */
export async function pickDateYearsAhead(testId: string, yearsAhead: number): Promise<string> {
    const field = byTestId(testId);
    await tap(field);
    const year = new Date().getFullYear();
    await stepWheel('year', year + yearsAhead, 10000);
    await closePicker(field);
    return fieldValue(field);
}

/** Opens a time field, sets it to `HH:MM` (24-hour), closes it, and returns the shown value. */
export async function pickTime(testId: string, time: string): Promise<string> {
    const [hours, minutes] = time.split(':');
    const field = byTestId(testId);
    await tap(field);
    if (driver.isIOS) {
        await stepWheel('hour', Number(hours), 24);
        await stepWheel('minute', Number(minutes), 60);
    } else {
        await typeAndroidTime(hours.padStart(2, '0'), minutes.padStart(2, '0'));
    }
    await closePicker(field);
    return fieldValue(field);
}
