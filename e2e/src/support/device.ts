import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { $, $$, browser, driver } from '@wdio/globals';
import type { ChainablePromiseElement } from 'webdriverio';

export const FIXTURES_DIR = path.resolve(__dirname, '../../fixtures');
export type Fixture = 'boundary.png' | 'front-view.jpg' | 'equipment.jpg';

const ANDROID_SDK = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? path.join(os.homedir(), 'Library/Android/sdk');
const ADB = path.join(ANDROID_SDK, 'platform-tools', 'adb');

/** The simulator / emulator the session is running on. */
export function deviceId(): string {
    const caps = driver.capabilities as Record<string, unknown>;
    const id = (caps.udid ?? caps['appium:udid'] ?? caps.deviceUDID ?? caps['appium:deviceUDID']) as string | undefined;
    if (!id) throw new Error('[e2e] The Appium session has no device udid');
    return id;
}

function adb(...args: string[]): string {
    return execFileSync(ADB, ['-s', deviceId(), ...args], { encoding: 'utf8' });
}

/**
 * Adds a fixture image to the device's photo library as its newest photo, so
 * the photo picker shows it first. Each copy gets a unique name and the current
 * time, as if the user had just taken it.
 */
export async function addPhotoToLibrary(fixture: Fixture): Promise<void> {
    const { name, ext } = path.parse(fixture);
    const copy = path.join(os.tmpdir(), `bapp-e2e-${name}-${Date.now()}${ext}`);
    // Written rather than copied: macOS clones a copied file with the fixture's
    // creation date, which the library would use to date (and order) the photo.
    fs.writeFileSync(copy, fs.readFileSync(path.join(FIXTURES_DIR, fixture)));
    try {
        if (driver.isIOS) {
            execFileSync('xcrun', ['simctl', 'addmedia', deviceId(), copy]);
        } else {
            const remote = `/sdcard/Pictures/${path.basename(copy)}`;
            adb('push', copy, remote);
            adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file://${remote}`);
        }
    } finally {
        fs.rmSync(copy, { force: true });
    }
    // Give the media library a moment to index the new photo.
    await browser.pause(1500);
}

/**
 * Runs `fn` with XCUITest's automatic alert handling switched off. `autoAcceptAlerts`
 * treats the app's native action sheets and the share sheet as alerts and
 * dismisses them before they can be used, so steps that open one run inside this
 * and accept any system permission prompt themselves (see acceptSystemAlert).
 */
export async function withNativeSheets<T>(fn: () => Promise<T>): Promise<T> {
    if (!driver.isIOS) return fn();
    await driver.updateSettings({ defaultAlertAction: '' });
    try {
        return await fn();
    } finally {
        await driver.updateSettings({ defaultAlertAction: 'accept' });
    }
}

/**
 * Accepts a system permission prompt (photo library, camera) if one appears
 * within `timeoutMs`. Android permissions are granted at install
 * (`autoGrantPermissions`), so this only acts on iOS.
 */
export async function acceptSystemAlert(timeoutMs = 4000): Promise<void> {
    if (!driver.isIOS) return;
    const preferred = ['Allow Full Access', 'Allow', 'OK'];
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const buttons = (await driver.execute('mobile: alert', { action: 'getButtons' }).catch(() => undefined)) as string[] | undefined;
        const label = buttons && preferred.find((candidate) => buttons.includes(candidate));
        if (label) {
            await driver.execute('mobile: alert', { action: 'accept', buttonLabel: label });
            return;
        }
        await browser.pause(300);
    }
}

/**
 * The iOS picker can open scrolled to the bottom of a long library (e.g. the
 * iPad landscape popover), leaving the newest photo under the "Photos" bar,
 * where a tap lands outside the popover and dismisses it. Drag the grid down
 * until the photo sits below the bar.
 */
async function scrollPhotoIntoView(photo: ChainablePromiseElement): Promise<void> {
    const grid = $('~photosView_content_scroll_view');
    if (!(await grid.isExisting())) return;
    const gridRect = await driver.getElementRect(await grid.elementId);
    const bar = $('-ios class chain:**/XCUIElementTypeNavigationBar[`name == "Photos"`]');
    const top = (await bar.isExisting())
        ? await driver.getElementRect(await bar.elementId).then((r) => r.y + r.height)
        : gridRect.y;
    for (let attempt = 0; attempt < 5; attempt++) {
        const { x, y, width } = await driver.getElementRect(await photo.elementId);
        if (y >= top) return;
        const fromY = gridRect.y + gridRect.height / 3;
        const toY = Math.min(fromY + (top - y) + 20, gridRect.y + gridRect.height - 10);
        // A press-and-hold drag would long-press the photo, so swipe instead.
        await driver.action('pointer', { parameters: { pointerType: 'touch' } })
            .move({ x: Math.round(x + width / 2), y: Math.round(fromY) })
            .down()
            .move({ x: Math.round(x + width / 2), y: Math.round(toY), duration: 400 })
            .pause(200)
            .up()
            .perform();
        await browser.pause(500);
    }
}

/** In the system photo picker, picks the newest photo (the one just added). */
export async function pickNewestPhoto(): Promise<void> {
    await acceptSystemAlert();
    if (driver.isIOS) {
        // PHPicker lists the library newest first. Its cells report
        // visible="false" to XCUITest, so tap the first one by its position.
        const first = $('-ios class chain:**/XCUIElementTypeImage[`name == "PXGGridLayout-Info"`]');
        await first.waitForExist({ timeout: 20000 });
        await scrollPhotoIntoView(first);
        const { x, y, width, height } = await driver.getElementRect(await first.elementId);
        await driver.execute('mobile: tap', { x: x + width / 2, y: y + height / 2 });
    } else {
        // The Android photo picker also lists the newest photo first. Newer
        // devices have the Compose picker (cells described "Photo taken on …");
        // older ones the MediaProvider picker with thumbnail ids.
        const first = $(
            '(//*[starts-with(@content-desc, "Photo taken on")]'
            + ' | //*[@resource-id="com.google.android.providers.media.module:id/icon_thumbnail"])[1]',
        );
        await first.waitForDisplayed({ timeout: 20000 });
        await first.click();
        // The Compose picker may open in multi-select mode, where the pick
        // only returns once Done is tapped.
        const done = $('//*[@text="Done"]');
        if (await done.waitForDisplayed({ timeout: 2000 }).catch(() => false)) await done.click();
    }
}

/**
 * Taps whichever element matching `selector` sits lowest on screen. A confirm
 * modal's button can share its label with the control that opened it (e.g.
 * "Return home" in the header), and the tree order doesn't say which is which.
 */
export async function tapLowest(selector: string): Promise<void> {
    let matches: WebdriverIO.Element[] = [];
    await browser.waitUntil(async () => (matches = Array.from(await $$(selector))).length > 0, { timeout: 20000 });
    const ys = await Promise.all(matches.map(async (m) => (await m.getLocation()).y));
    await matches[ys.indexOf(Math.max(...ys))].click();
}

/** Taps the last element matching `selector`, e.g. a modal rendered after the screen. */
export async function tapLast(selector: string): Promise<void> {
    let matches: WebdriverIO.Element[] = [];
    await browser.waitUntil(async () => (matches = Array.from(await $$(selector))).length > 0, { timeout: 20000 });
    await matches[matches.length - 1].click();
}
