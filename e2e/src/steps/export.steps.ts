import path from 'node:path';

import { When, Then, DataTable } from '@wdio/cucumber-framework';
import { $, browser, expect } from '@wdio/globals';

import { surveyStatusScreen } from '../screens/admin.screen';
import { tap, scrollIntoView } from '../support/actions';
import { withNativeSheets } from '../support/device';
import {
    ExportContents,
    clearSavedExports,
    expectNoBrokenImages,
    imageSize,
    readWorkbook,
    renderHtml,
    saveExportToFiles,
    unzipExport,
} from '../support/export';
import { state } from '../support/world';

let contents: ExportContents | undefined;

function exported(): ExportContents {
    if (!contents) throw new Error('The export has not been saved and unzipped yet');
    return contents;
}

/** Matches an export entry against a pattern where `*` stands for any characters. */
function matches(pattern: string, name: string): boolean {
    const regex = new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    return regex.test(name);
}

async function startExport(): Promise<void> {
    const button = surveyStatusScreen.export();
    await scrollIntoView(button);
    await tap(button);
}

When('the admin exports the survey report and saves it to Files', async () => {
    contents = undefined;
    clearSavedExports();
    await withNativeSheets(startExport);
    state.exportZip = await saveExportToFiles();
    contents = await unzipExport(state.exportZip);
});

When('the admin exports the survey report', async () => {
    await withNativeSheets(startExport);
});

Then('the share sheet opens', async () => {
    // Android's chooser lives in the system intent resolver, whose ids vary by version.
    const chooser = $('//*[contains(@resource-id, "chooser") or contains(@resource-id, "resolver")]');
    await chooser.waitForExist({ timeout: 60000 });
    await browser.back();
});

Then(/^the export is named after the survey "(.*)" in "(.*)"$/, async (name: string, postcode: string) => {
    const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    expect(path.basename(exported().zip)).toMatch(new RegExp(`^${slug(name)}-${slug(postcode)}(-\\d{4}-\\d{2}-\\d{2})?-results\\.zip$`));
});

Then('the export contains:', async (table: DataTable) => {
    const files = exported().files;
    for (const [pattern] of table.raw()) {
        if (!files.some((file) => matches(pattern, file))) {
            throw new Error(`No "${pattern}" in the export. It contains:\n${files.join('\n')}`);
        }
    }
});

Then('every image in the export opens', async () => {
    const images = exported().files.filter((file) => /\.(png|jpe?g)$/i.test(file));
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) {
        const { width, height } = imageSize(path.join(exported().folder, image));
        expect(width).toBeGreaterThan(0);
        expect(height).toBeGreaterThan(0);
    }
});

Then(/^the spreadsheet has the sheets "(.*)"$/, async (list: string) => {
    const sheets = Object.keys(readWorkbook(path.join(exported().folder, 'survey-data.xlsx')));
    for (const sheet of list.split('", "')) expect(sheets).toContain(sheet);
});

Then(/^the spreadsheet's "(.*)" sheet shows:$/, async (sheet: string, table: DataTable) => {
    const rows = readWorkbook(path.join(exported().folder, 'survey-data.xlsx'))[sheet];
    if (!rows) throw new Error(`No "${sheet}" sheet in the spreadsheet`);
    for (const [label, value] of table.raw()) {
        const row = rows.find((r) => r[0] === label);
        expect(row?.[1]).toEqual(value);
    }
});

Then(/^the spreadsheet's "(.*)" sheet has an observation with:$/, async (sheet: string, table: DataTable) => {
    const rows = readWorkbook(path.join(exported().folder, 'survey-data.xlsx'))[sheet];
    if (!rows) throw new Error(`No "${sheet}" sheet in the spreadsheet`);
    const headerAt = rows.findIndex((r) => r.includes('Species'));
    if (headerAt < 0) throw new Error(`No observation table in the "${sheet}" sheet`);
    const header = rows[headerAt];
    const records = rows.slice(headerAt + 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
    const expected = Object.fromEntries(table.raw());
    const found = records.find((record) => Object.entries(expected).every(([column, value]) => record[column] === value));
    if (!found) {
        throw new Error(`No observation matching ${JSON.stringify(expected)} in "${sheet}":\n${JSON.stringify(records, null, 1)}`);
    }
});

Then(/^the HTML report opens in a browser with the title "(.*)", its images and a flight path$/, async (title: string) => {
    const html = await renderHtml(path.join(exported().folder, 'flight-paths.html'));
    expect(html.title).toContain(title);
    await expectNoBrokenImages(html);
    expect(html.flightPaths).toBeGreaterThan(0);
});
