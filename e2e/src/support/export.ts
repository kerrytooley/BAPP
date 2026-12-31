import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { $, browser, expect } from '@wdio/globals';
import JSZip from 'jszip';
import { remote } from 'webdriverio';
import * as XLSX from 'xlsx';

import { deviceId, withNativeSheets } from './device';

/**
 * The simulator's "On My iPhone" folders. The Files app keeps them in an app
 * group container whose name differs per simulator, so every container is searched.
 */
function filesAppFolders(): string[] {
    const groups = path.join(
        os.homedir(),
        'Library/Developer/CoreSimulator/Devices',
        deviceId(),
        'data/Containers/Shared/AppGroup',
    );
    if (!fs.existsSync(groups)) return [];
    return fs
        .readdirSync(groups)
        .map((group) => path.join(groups, group, 'File Provider Storage'))
        .filter((folder) => fs.existsSync(folder));
}

function savedExports(): string[] {
    return filesAppFolders().flatMap((folder) =>
        fs.readdirSync(folder).filter((name) => name.endsWith('-results.zip')).map((name) => path.join(folder, name)),
    );
}

/** Removes earlier exports, so saving doesn't ask to replace a file of the same name. */
export function clearSavedExports(): void {
    for (const file of savedExports()) fs.rmSync(file);
}

/**
 * From the share sheet, saves the export to "On My iPhone" in the Files app and
 * returns the zip's path on the host. iOS simulator only.
 */
export async function saveExportToFiles(): Promise<string> {
    await withNativeSheets(async () => {
        // The share sheet's action cells aren't reported as displayed, so the
        // cell is clicked without waiting for it to be.
        const saveToFiles = $('-ios class chain:**/XCUIElementTypeCell[`label == "Save to Files"`]');
        await saveToFiles.waitForExist({ timeout: 30000 });
        await saveToFiles.click();
        // iOS 27 names the button "DOCPicker.actionButton"; its label is still "Save".
        const save = $('-ios predicate string:type == "XCUIElementTypeButton" AND label == "Save"');
        await save.waitForDisplayed({ timeout: 20000 });
        // A tap while the sheet is still presenting (seen on iPad landscape) is
        // swallowed, so keep tapping until the sheet closes.
        await browser.waitUntil(
            async () => {
                if (await save.isDisplayed()) await save.click();
                return !(await save.isExisting());
            },
            { timeout: 20000, interval: 2000, timeoutMsg: 'The Files save sheet did not close' },
        );
    });
    let zip: string | undefined;
    await browser.waitUntil(
        async () => {
            zip = savedExports()[0];
            return !!zip && fs.statSync(zip).size > 0;
        },
        { timeout: 20000, timeoutMsg: 'The export was not saved to the Files app' },
    );
    return zip!;
}

export interface ExportContents {
    zip: string;
    folder: string;
    files: string[];
}

/** Unzips the export to a temporary folder. */
export async function unzipExport(zipPath: string): Promise<ExportContents> {
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bapp-export-'));
    const files: string[] = [];
    for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;
        const target = path.join(folder, entry.name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, await entry.async('nodebuffer'));
        files.push(entry.name);
    }
    return { zip: zipPath, folder, files: files.sort() };
}

/** Opens an image with macOS's image tool, returning its size; fails if it can't be decoded. */
export function imageSize(file: string): { width: number; height: number } {
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' });
    const width = Number(/pixelWidth: (\d+)/.exec(out)?.[1] ?? 0);
    const height = Number(/pixelHeight: (\d+)/.exec(out)?.[1] ?? 0);
    if (!width || !height) throw new Error(`${path.basename(file)} is not a readable image:\n${out}`);
    return { width, height };
}

/** Parses the spreadsheet, returning each sheet as rows of cell text. */
export function readWorkbook(file: string): Record<string, string[][]> {
    const book = XLSX.read(fs.readFileSync(file), { type: 'buffer' });
    return Object.fromEntries(
        book.SheetNames.map((name) => [
            name,
            XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: false, defval: '' })
                .map((row) => row.map((cell) => String(cell))),
        ]),
    );
}

export interface RenderedHtml {
    title: string;
    headings: string[];
    images: { id: string; width: number }[];
    flightPaths: number;
    errors: string[];
}

/** Opens the HTML report in headless Chrome and reports what rendered. */
export async function renderHtml(file: string): Promise<RenderedHtml> {
    const chrome = await remote({
        logLevel: 'error',
        capabilities: {
            browserName: 'chrome',
            'goog:chromeOptions': { args: ['--headless=new', '--no-sandbox'] },
            'goog:loggingPrefs': { browser: 'ALL' },
        } as WebdriverIO.Capabilities,
    });
    try {
        await chrome.url(`file://${file}`);
        await chrome.waitUntil(
            () => chrome.execute(() => [...document.images].every((img) => img.complete)),
            { timeout: 10000, timeoutMsg: 'The report images did not finish loading' },
        );
        const rendered = await chrome.execute(() => ({
            title: document.getElementById('survey-title')?.textContent ?? '',
            headings: [...document.querySelectorAll('h2')].map((h) => h.textContent ?? ''),
            images: [...document.images].map((img) => ({ id: img.id || img.alt || img.src.slice(0, 30), width: img.naturalWidth })),
            flightPaths: document.querySelectorAll('#figure-overlay polyline').length,
        }));
        const logs = (await chrome.getLogs('browser')) as { level: string; message: string }[];
        return { ...rendered, errors: logs.filter((log) => log.level === 'SEVERE').map((log) => log.message) };
    } finally {
        await chrome.deleteSession();
    }
}

export async function expectNoBrokenImages(html: RenderedHtml): Promise<void> {
    expect(html.images.length).toBeGreaterThan(0);
    expect(html.images.filter((img) => img.width === 0)).toEqual([]);
    expect(html.errors).toEqual([]);
}
