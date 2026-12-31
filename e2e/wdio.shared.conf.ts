import fs from 'node:fs';
import path from 'node:path';
import { browser } from '@wdio/globals';
import type { Options } from '@wdio/types';
import { ensureEmulatorsRunning, stopEmulators } from './src/support/emulators';
import { ensureToxiproxyRunning, stopToxiproxy } from './src/support/network';
import { startPostcodes, stopPostcodes } from './src/support/postcodes';

// One suite per feature directory: `smoke` plus each journey under
// features/journeys/<name>, so `--suite export` runs just that journey.
const featuresDir = path.resolve(__dirname, 'features');
const journeysDir = path.join(featuresDir, 'journeys');
const suites: Record<string, string[]> = {
    smoke: ['./features/smoke/**/*.feature'],
    journeys: ['./features/journeys/**/*.feature'],
};
for (const name of fs.existsSync(journeysDir) ? fs.readdirSync(journeysDir) : []) {
    if (fs.statSync(path.join(journeysDir, name)).isDirectory()) {
        suites[name] = [`./features/journeys/${name}/**/*.feature`];
    }
}

// Scenarios that can only run on one platform are tagged @ios-only /
// @android-only. Combine CUCUMBER_TAGS with the platform exclusion.
export function tagExpressionFor(platform: 'ios' | 'android'): string {
    const exclude = platform === 'ios'
        ? 'not @android-only'
        // Google's map reports nothing without a valid key, so a pin can't be placed.
        : `not @ios-only${process.env.GOOGLE_MAPS_ANDROID_API_KEY ? '' : ' and not @site-map'}`;
    const extra = process.env.CUCUMBER_TAGS?.trim();
    return extra ? `(${extra}) and ${exclude}` : exclude;
}

// Shared WebdriverIO configuration for the BAPP mobile e2e suite.
// Platform-specific configs (wdio.ios.conf.ts / wdio.android.conf.ts) extend
// this and supply the Appium capabilities for their target device.
export const shared: Omit<WebdriverIO.Config, 'capabilities'> = {
    runner: 'local',
    tsConfigPath: './tsconfig.json',

    specs: ['./features/**/*.feature'],
    suites,
    maxInstances: 1,

    logLevel: (process.env.WDIO_LOG_LEVEL as Options.Testrunner['logLevel']) ?? 'warn',
    // E2E_FAIL_FAST=1: stop at the first failing scenario (used by test:*:focus).
    bail: process.env.E2E_FAIL_FAST === '1' ? 1 : 0,
    waitforTimeout: 20000,
    connectionRetryTimeout: 120000,
    connectionRetryCount: 3,

    // The Appium service boots a local Appium server for the duration of the run.
    services: [
        [
            'appium',
            {
                args: {
                    address: '127.0.0.1',
                    relaxedSecurity: true,
                },
            },
        ],
    ],

    // The app under test is built against the Firebase Emulator Suite, reached
    // through Toxiproxy so scenarios can degrade the connection. Start both for
    // the run (or reuse ones already running) and stop them afterwards.
    onPrepare: async () => {
        await ensureEmulatorsRunning();
        try {
            await startPostcodes();
            await ensureToxiproxyRunning();
        } catch (error) {
            await stopPostcodes();
            await stopEmulators();
            throw error;
        }
    },
    onComplete: async () => {
        await stopToxiproxy();
        await stopPostcodes();
        await stopEmulators();
    },

    // A screenshot and the element tree of every failed step, in e2e/screenshots,
    // to see what the phone showed. With E2E_SCREENSHOTS=all, every passing step
    // is also captured (in run order, under screenshots/steps) to review layouts.
    afterStep: async (step, scenario, result) => {
        const name = `${scenario.name} - ${step.text}`.replace(/[^\w.-]+/g, '_').slice(0, 150);
        if (result.passed) {
            if (process.env.E2E_SCREENSHOTS !== 'all') return;
            const stepsDir = path.resolve(__dirname, 'screenshots', 'steps');
            fs.mkdirSync(stepsDir, { recursive: true });
            const order = String(fs.readdirSync(stepsDir).length + 1).padStart(4, '0');
            await browser.saveScreenshot(path.join(stepsDir, `${order}-${name}.png`)).catch(() => undefined);
            return;
        }
        const dir = path.resolve(__dirname, 'screenshots');
        fs.mkdirSync(dir, { recursive: true });
        await browser.saveScreenshot(path.join(dir, `${name}.png`)).catch(() => undefined);
        const source = await browser.getPageSource().catch(() => undefined);
        if (source) fs.writeFileSync(path.join(dir, `${name}.xml`), source);
    },

    framework: 'cucumber',
    reporters: ['spec'],
    cucumberOpts: {
        require: ['./src/steps/**/*.steps.ts'],
        backtrace: true,
        requireModule: [],
        failFast: process.env.E2E_FAIL_FAST === '1',
        tags: process.env.CUCUMBER_TAGS ?? '',
        timeout: 120000,
        ignoreUndefinedDefinitions: false,
        retry: 0,
    },
};
