import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, webkit, type Browser, type BrowserContextOptions, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { colourCoverage } from './path-colours';
import { sampleHtml, sampleReport } from './sample-report';

const COLOURS = sampleReport.figures[0].paths.map((path) => path.color);
const SCREENS = { phone: { width: 360, height: 740 }, desktop: { width: 1280, height: 900 } };

const folder = mkdtempSync(join(tmpdir(), 'bapp-report-'));
const url = pathToFileURL(join(folder, 'flight-paths.html')).href;
writeFileSync(join(folder, 'flight-paths.html'), sampleHtml());
afterAll(() => rmSync(folder, { recursive: true }));

describe.each([chromium, webkit].map((type) => ({ name: type.name(), type })))('report in $name', ({ type }) => {
  let browser: Browser;
  let decoder: Page;
  beforeAll(async () => {
    browser = await type.launch();
    decoder = await browser.newPage();
  });
  afterAll(() => browser?.close());

  async function open(options: BrowserContextOptions, query = ''): Promise<Page> {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    page.on('pageerror', (error) => { throw error; });
    await page.goto(url + query);
    return page;
  }

  const coverages = async (page: Page) =>
    colourCoverage(decoder, await page.locator('.figure-stage:visible').first().screenshot(), COLOURS);

  const cases = Object.entries(SCREENS).flatMap(([screen, viewport]) =>
    [true, false].map((javaScriptEnabled) => ({
      screen, viewport, javaScriptEnabled, scripts: javaScriptEnabled ? 'on' : 'off',
    })));

  it.each(cases)('draws every flight path and pin ($screen, scripts $scripts)', async ({ viewport, javaScriptEnabled }) => {
    const page = await open({ viewport, javaScriptEnabled });
    expect(await page.locator('#report-main').isVisible()).toBe(javaScriptEnabled);
    for (const coverage of await coverages(page)) expect(coverage).toBeGreaterThan(0.65);
    const stage = page.locator('.figure-stage:visible').first();
    expect(await stage.locator('.pin-marker').count()).toBe(3);
    const [image, overlay] = await Promise.all([
      stage.locator('img').boundingBox(),
      stage.locator('.figure-overlay').boundingBox(),
    ]);
    expect(overlay).toEqual(image);
    if (javaScriptEnabled) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
    await page.context().close();
  });

  it('hides an unticked path on screen and in print', async () => {
    const page = await open({ viewport: SCREENS.desktop });
    await page.getByLabel('1A', { exact: true }).uncheck();
    let [first, second] = await coverages(page);
    expect(first).toBe(0);
    expect(second).toBeGreaterThan(0.65);

    await page.emulateMedia({ media: 'print' });
    expect(await page.locator('#report-main').isVisible()).toBe(false);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
    [first, second] = await coverages(page);
    expect(first).toBe(0);
    expect(second).toBeGreaterThan(0.65);
    await page.context().close();
  });

  it('opens the figure and path a coveragesheet link points at', async () => {
    const page = await open({ viewport: SCREENS.phone }, '?fig=loc_loc_2&obs=obs_3');
    expect(await page.locator('#figure-title').textContent()).toBe('Sam Sample Surveyor View');
    expect(await page.locator('.highlight').textContent()).toContain('3A');
    await page.context().close();
  });
});
