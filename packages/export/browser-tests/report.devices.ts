import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { colourCoverage } from './path-colours';
import { sampleHtml, sampleReport } from './sample-report';

const COLOURS = sampleReport.figures[0].paths.map((path) => path.color);
const SCREENSHOTS = fileURLToPath(new URL('../device-screenshots/', import.meta.url));
const ONLY = process.env.REPORT_DEVICE;

const run = (command: string, args: string[]) =>
  execFileSync(command, args, { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

function findAdb(): string {
  const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk');
  const adb = join(sdk, 'platform-tools/adb');
  return existsSync(adb) ? adb : 'adb';
}
const ADB = findAdb();

function list(find: () => string[]): string[] {
  try {
    return find().filter((id) => !ONLY || id === ONLY);
  } catch {
    return [];
  }
}
const androids = list(() =>
  [...run(ADB, ['devices']).toString().matchAll(/^(\S+)\tdevice$/gm)].map((match) => match[1]));
const simulators = list(() => {
  const { devices } = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', 'booted', '--json']).toString());
  return (Object.entries(devices) as [string, { udid: string }[]][])
    .filter(([runtime]) => runtime.includes('iOS'))
    .flatMap(([, booted]) => booted.map((device) => device.udid));
});

let browser: Browser;
let decoder: Page;
let server: Server;
let port: number;

beforeAll(async () => {
  mkdirSync(SCREENSHOTS, { recursive: true });
  browser = await chromium.launch();
  decoder = await browser.newPage();
  server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(sampleHtml());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await browser?.close();
  server?.close();
});

/** Screenshots until every flight path has been seen crossing the figure. */
async function expectPaths(name: string, screenshot: () => Buffer, scroll: () => void = () => {}): Promise<void> {
  let best = COLOURS.map(() => 0);
  for (let attempt = 0; attempt < 12; attempt++) {
    await wait(2500);
    const png = screenshot();
    writeFileSync(join(SCREENSHOTS, `${name}.png`), png);
    const coverage = await colourCoverage(decoder, png, COLOURS);
    best = best.map((value, index) => Math.max(value, coverage[index]));
    if (best.every((value) => value > 0.4)) return;
    scroll();
  }
  const missing = COLOURS.filter((_, index) => best[index] <= 0.4);
  expect(missing, `flight paths not drawn; see ${SCREENSHOTS}${name}.png`).toEqual([]);
}

it('has a device to check', () => {
  expect(
    [...androids, ...simulators].length,
    'Start an Android emulator or iOS simulator (or plug in a phone with USB debugging) first.',
  ).toBeGreaterThan(0);
});

describe.each(androids)('Android %s', (serial) => {
  const adb = (...args: string[]) => run(ADB, ['-s', serial, ...args]);
  const shell = (command: string) => adb('shell', command).toString();
  const capture = () => adb('exec-out', 'screencap', '-p');
  const installed = (name: string) => shell('pm list packages').split(/\r?\n/).includes(`package:${name}`);

  function swipeUp(): void {
    const [width, height] = shell('wm size').match(/(\d+)x(\d+)\s*$/)!.slice(1).map(Number);
    shell(`input swipe ${width / 2} ${Math.round(height * 0.7)} ${width / 2} ${Math.round(height * 0.4)} 500`);
  }

  // The built-in viewer runs no scripts and uses the phone's own WebView.
  it.skipIf(!installed('com.android.htmlviewer'))('draws flight paths in the built-in HTML viewer', async () => {
    const name = 'bapp-report-check.html';
    const local = join(tmpdir(), name);
    writeFileSync(local, sampleHtml());
    adb('push', local, `/sdcard/Download/${name}`);
    try {
      shell('content call --uri content://media --method scan_volume --arg external_primary');
      const files = shell('content query --uri content://media/external/file --projection _id:_data');
      const id = files.match(new RegExp(`_id=(\\d+), _data=\\S*/${name}`))?.[1];
      expect(id, 'the report was not indexed on the device').toBeTruthy();
      shell('am start -S -W --grant-read-uri-permission -n com.android.htmlviewer/.HTMLViewerActivity '
        + `-a android.intent.action.VIEW -t text/html -d content://media/external/file/${id}`);
      await expectPaths(`android-${serial}-viewer`, capture, swipeUp);
    } finally {
      shell('am force-stop com.android.htmlviewer');
      shell(`rm -f /sdcard/Download/${name}`);
    }
  });

  it.skipIf(!installed('com.android.chrome'))('draws flight paths in Chrome', async () => {
    const flags = '/data/local/tmp/chrome-command-line';
    adb('reverse', `tcp:${port}`, `tcp:${port}`);
    // Skips Chrome's welcome screens; undone below.
    shell(`echo "chrome --disable-fre --no-default-browser-check --no-first-run" > ${flags}`);
    shell('am set-debug-app --persistent com.android.chrome');
    // Otherwise Chrome's prompt to allow notifications (Android 13+) covers the report.
    const notifications = 'com.android.chrome android.permission.POST_NOTIFICATIONS';
    const asks = shell('dumpsys package com.android.chrome').includes('POST_NOTIFICATIONS: granted=false');
    if (asks) shell(`pm grant ${notifications}`);
    try {
      shell('am start -S -W -n com.android.chrome/com.google.android.apps.chrome.Main '
        + `-a android.intent.action.VIEW -d "http://localhost:${port}/flight-paths.html#report-main"`);
      await expectPaths(`android-${serial}-chrome`, capture);
    } finally {
      if (asks) shell(`pm revoke ${notifications}`);
      shell('am clear-debug-app');
      shell(`rm -f ${flags}`);
      adb('reverse', '--remove', `tcp:${port}`);
    }
  });
});

describe.each(simulators)('iOS simulator %s', (udid) => {
  it('draws flight paths in Safari', async () => {
    run('xcrun', ['simctl', 'openurl', udid, `http://localhost:${port}/flight-paths.html#report-main`]);
    const file = join(SCREENSHOTS, `ios-${udid}-safari.png`);
    await expectPaths(`ios-${udid}-safari`, () => {
      run('xcrun', ['simctl', 'io', udid, 'screenshot', file]);
      return readFileSync(file);
    });
  });
});
