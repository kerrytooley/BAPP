import { driver } from '@wdio/globals';
import type { ChainablePromiseElement } from 'webdriverio';

import { byTestId } from './selectors';

const DEFAULT_TIMEOUT = 20000;
const TYPING_ATTEMPTS = 3;
const SCROLL_ATTEMPTS = 6;

const LOADING_TIMEOUT = 60000;

/**
 * Waits for the app's full-screen loading overlay ("Creating survey…",
 * "Joining survey…") to go. It blocks touches, and on Android the screen
 * underneath stays in the accessibility tree, so a tap or swipe made while it
 * fades out would land on the overlay instead.
 */
export async function waitForLoadingToFinish(): Promise<void> {
    await byTestId('loading-overlay').waitForExist({
        reverse: true,
        timeout: LOADING_TIMEOUT,
        timeoutMsg: 'The app was still loading after 60s',
    });
}

export async function tap(element: ChainablePromiseElement): Promise<void> {
    await waitForLoadingToFinish();
    await element.waitForDisplayed({ timeout: DEFAULT_TIMEOUT });
    await element.click();
}

/** Taps a button that stays disabled until its screen has loaded, e.g. Continue on the survey confirmation. */
export async function tapWhenEnabled(element: ChainablePromiseElement): Promise<void> {
    await element.waitForEnabled({ timeout: DEFAULT_TIMEOUT });
    await tap(element);
}

async function currentValue(element: ChainablePromiseElement): Promise<string> {
    return driver.isIOS
        ? ((await element.getAttribute('value')) ?? '')
        : await element.getText();
}

/**
 * Types into a single-line text input and submits it, which also dismisses the
 * keyboard so it can't cover buttons. XCUITest occasionally drops a keystroke
 * (most often the second character, as the keyboard leaves shift mode), so the
 * value is read back and retyped until it matches. On iOS a trailing newline
 * submits the field; on Android it would be typed into the field as text, so the
 * keyboard's "done" action submits it instead.
 */
export async function enterText(
    element: ChainablePromiseElement,
    value: string,
): Promise<void> {
    await waitForLoadingToFinish();
    await element.waitForDisplayed({ timeout: DEFAULT_TIMEOUT });
    let typed = '';
    for (let attempt = 0; attempt < TYPING_ATTEMPTS; attempt++) {
        await element.click();
        await element.clearValue();
        const lastAttempt = attempt === TYPING_ATTEMPTS - 1;
        if (driver.isIOS && lastAttempt) {
            // The iOS 27 keyboard can drop the key typed straight after a
            // capital (e.g. "AudioMoth" -> "AdioMoth") while Shift is still
            // releasing, the same way on every fast retry. One key per
            // command gives it time to settle.
            for (const char of value) await element.addValue(char);
            await element.addValue('\n');
        } else if (driver.isIOS) {
            await element.setValue(`${value}\n`);
        } else {
            await element.setValue(value);
            await driver.execute('mobile: performEditorAction', { action: 'done' });
        }
        typed = await currentValue(element);
        if (typed === value) return;
    }
    throw new Error(`Typed "${value}" but the field contains "${typed}"`);
}

export async function readText(
    element: ChainablePromiseElement,
): Promise<string> {
    await element.waitForDisplayed({ timeout: DEFAULT_TIMEOUT });
    return (await element.getText()).trim();
}

/**
 * Swipes the current screen until the element is on screen. Swiping `up`
 * reveals content further down; `down` reveals content above. `gently` avoids
 * flinging past an element that is only just off screen.
 */
export async function scrollIntoView(
    element: ChainablePromiseElement,
    direction: 'up' | 'down' = 'up',
    { gently = false } = {},
): Promise<void> {
    await waitForLoadingToFinish();
    // iOS reports off-screen elements; Android's tree only has what is on
    // screen, so there the element may only appear after scrolling.
    if (driver.isIOS) await element.waitForExist({ timeout: DEFAULT_TIMEOUT });
    for (let attempt = 0; attempt < SCROLL_ATTEMPTS; attempt++) {
        if ((await element.isExisting()) && (await element.isDisplayed())) return;
        if (driver.isIOS) {
            await driver.execute('mobile: swipe', gently ? { direction, velocity: 400 } : { direction });
        } else {
            const { width, height } = await driver.getWindowSize();
            await driver.execute('mobile: swipeGesture', {
                left: 0, top: height * 0.3, width, height: height * 0.4,
                direction, ...(gently ? { percent: 0.5, speed: 1000 } : { percent: 0.75 }),
            });
        }
    }
    throw new Error(`Element ${element.selector} is still off screen after scrolling`);
}

/**
 * Taps `retry` until `succeeded` appears, like a user trying again until the
 * app gets through. After the signal returns, Firestore reconnects on its own
 * backoff timer, so the first retries can still fail. Logs how long it took.
 *
 * Each attempt waits longer than the app's 8 s lookup deadline, so an attempt
 * has either got through or shown its error before the next tap; and success
 * is checked again before every retry. Otherwise a late success plus another
 * tap can press the next screen's button of the same name.
 */
export async function retryUntilDisplayed(
    retry: () => Promise<void>,
    succeeded: () => ChainablePromiseElement,
    { timeoutMs = 60_000, attemptMs = 10_000 } = {},
): Promise<void> {
    const started = Date.now();
    for (let attempt = 1; ; attempt++) {
        if (attempt > 1 && (await succeeded().isDisplayed().catch(() => false))) return;
        await retry();
        if (await succeeded().waitForDisplayed({ timeout: attemptMs }).catch(() => false)) {
            if (attempt > 1) {
                console.log(`[e2e] Got through on attempt ${attempt}, after ${((Date.now() - started) / 1000).toFixed(1)}s`);
            }
            return;
        }
        if (Date.now() - started > timeoutMs) {
            throw new Error(`[e2e] Still failing after ${attempt} attempts over ${timeoutMs / 1000}s`);
        }
    }
}

async function rectOf(element: ChainablePromiseElement) {
    await element.waitForExist({ timeout: DEFAULT_TIMEOUT });
    return driver.getElementRect(await element.elementId);
}

/** Taps a point within an element, given as fractions of its width and height. */
export async function tapWithin(element: ChainablePromiseElement, fx = 0.5, fy = 0.5): Promise<void> {
    await waitForLoadingToFinish();
    const { x, y, width, height } = await rectOf(element);
    const point = { x: Math.round(x + width * fx), y: Math.round(y + height * fy) };
    if (driver.isIOS) {
        await driver.execute('mobile: tap', point);
        return;
    }
    await driver
        .action('pointer', { parameters: { pointerType: 'touch' } })
        .move(point)
        .down()
        .pause(80)
        .up()
        .perform();
}

/**
 * Draws a stroke across an element with a finger, left to right with a slight
 * arc. Kept horizontal so a bottom sheet doesn't read it as a pull-down.
 */
export async function drawStroke(element: ChainablePromiseElement): Promise<void> {
    const { x, y, width, height } = await rectOf(element);
    const at = (fx: number, fy: number) => ({ x: Math.round(x + width * fx), y: Math.round(y + height * fy) });
    await driver
        .action('pointer', { parameters: { pointerType: 'touch' } })
        .move(at(0.2, 0.5))
        .down()
        .pause(100)
        .move({ ...at(0.5, 0.45), duration: 300 })
        .move({ ...at(0.8, 0.5), duration: 300 })
        .up()
        .perform();
}

/**
 * Swipes the row containing an element to the left, e.g. to reveal its Delete
 * button. The drag starts on the element and runs most of the way across the
 * screen, so a small element (like a row's Edit button) still swipes its row.
 */
export async function swipeLeft(element: ChainablePromiseElement): Promise<void> {
    const { x, y, width, height } = await rectOf(element);
    const { width: screenWidth } = await driver.getWindowSize();
    const midY = Math.round(y + height / 2);
    const startX = Math.round(x + width / 2);
    await driver
        .action('pointer', { parameters: { pointerType: 'touch' } })
        .move({ x: startX, y: midY })
        .down()
        .pause(100)
        .move({ x: Math.min(startX, Math.round(screenWidth * 0.35)), y: midY, duration: 200 })
        .move({ x: Math.round(screenWidth * 0.1), y: midY, duration: 300 })
        .up()
        .perform();
}

/** Types into a multi-line field, where a newline would be text, then hides the keyboard. */
export async function enterMultilineText(element: ChainablePromiseElement, value: string): Promise<void> {
    await element.waitForDisplayed({ timeout: DEFAULT_TIMEOUT });
    if (driver.isIOS) {
        // An element click doesn't focus React Native's multi-line text view
        // (from RN 0.88), but a tap on its centre does, as a user's would.
        const { x, y, width, height } = await driver.getElementRect(await element.elementId);
        await driver.execute('mobile: tap', { x: Math.round(x + width / 2), y: Math.round(y + height / 2) });
        await driver.waitUntil(() => driver.isKeyboardShown(), { timeout: DEFAULT_TIMEOUT });
    } else {
        await element.click();
    }
    await element.clearValue();
    await element.setValue(value);
    if (driver.isIOS) {
        // Tapping above the keyboard dismisses it (the screens use
        // keyboardShouldPersistTaps="handled", so a tap on blank space blurs).
        // On taller notched phones (e.g. iPhone 18 Pro) y=60 can land in the
        // status bar, which doesn't blur, so check and retry lower down the
        // header (title / subtitle text, which isn't interactive).
        const { width } = await driver.getWindowSize();
        for (const y of [60, 120, 180]) {
            await driver.execute('mobile: tap', { x: Math.round(width / 2), y });
            const hidden = await driver
                .waitUntil(async () => !(await driver.isKeyboardShown()), { timeout: 3000 })
                .catch(() => false);
            if (hidden) return;
        }
        throw new Error('The keyboard is still shown after tapping above it');
    } else {
        await driver.hideKeyboard().catch(() => undefined);
    }
}

/** Drags a map from its centre, by a fraction of its width and height, slowly enough not to fling it. */
export async function panMap(map: ChainablePromiseElement, dx: number, dy: number): Promise<void> {
    const { x, y, width, height } = await rectOf(map);
    const from = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    await driver
        .action('pointer', { parameters: { pointerType: 'touch' } })
        .move(from)
        .down()
        .pause(100)
        .move({ x: Math.round(from.x + width * dx), y: Math.round(from.y + height * dy), duration: 600 })
        .pause(300)
        .up()
        .perform();
}

/** Spreads two fingers across a map, about its centre, to zoom in. */
export async function zoomIntoMap(map: ChainablePromiseElement): Promise<void> {
    const { x, y, width, height } = await rectOf(map);
    const midX = Math.round(x + width / 2);
    const midY = Math.round(y + height / 2);
    const finger = (side: 1 | -1) => driver
        .action('pointer', { id: side === 1 ? 'right' : 'left', parameters: { pointerType: 'touch' } })
        .move({ x: midX + side * 30, y: midY })
        .down()
        .pause(100)
        .move({ x: Math.round(midX + side * width * 0.4), y: midY, duration: 400 })
        .pause(200)
        .up();
    await driver.actions([finger(1), finger(-1)]);
}
