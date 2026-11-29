import { driver } from '@wdio/globals';
import type { ChainablePromiseElement } from 'webdriverio';

const DEFAULT_TIMEOUT = 20000;
const TYPING_ATTEMPTS = 3;
const SCROLL_ATTEMPTS = 6;

export async function tap(element: ChainablePromiseElement): Promise<void> {
    await element.waitForDisplayed({ timeout: DEFAULT_TIMEOUT });
    await element.click();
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
    await element.waitForDisplayed({ timeout: DEFAULT_TIMEOUT });
    let typed = '';
    for (let attempt = 0; attempt < TYPING_ATTEMPTS; attempt++) {
        await element.click();
        await element.clearValue();
        if (driver.isIOS) {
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

/** Swipes the current screen up until the element is on screen. */
export async function scrollIntoView(
    element: ChainablePromiseElement,
): Promise<void> {
    // iOS reports off-screen elements; Android's tree only has what is on
    // screen, so there the element may only appear after scrolling.
    if (driver.isIOS) await element.waitForExist({ timeout: DEFAULT_TIMEOUT });
    for (let attempt = 0; attempt < SCROLL_ATTEMPTS; attempt++) {
        if ((await element.isExisting()) && (await element.isDisplayed())) return;
        if (driver.isIOS) {
            await driver.execute('mobile: swipe', { direction: 'up' });
        } else {
            const { width, height } = await driver.getWindowSize();
            await driver.execute('mobile: swipeGesture', {
                left: 0, top: height * 0.3, width, height: height * 0.4,
                direction: 'up', percent: 0.75,
            });
        }
    }
    throw new Error(`Element ${element.selector} is still off screen after scrolling`);
}

/**
 * Taps `retry` until `succeeded` appears, like a user trying again until the
 * app gets through. After the signal returns, Firestore reconnects on its own
 * backoff timer, so the first retries can still fail. Logs how long it took.
 */
export async function retryUntilDisplayed(
    retry: () => Promise<void>,
    succeeded: () => ChainablePromiseElement,
    { timeoutMs = 60_000, attemptMs = 5_000 } = {},
): Promise<void> {
    const started = Date.now();
    for (let attempt = 1; ; attempt++) {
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
