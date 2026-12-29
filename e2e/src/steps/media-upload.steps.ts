import { Given, When, Then } from '@wdio/cucumber-framework';
import { expect } from '@wdio/globals';

import { setUpSurvey } from '../flows/admin';
import {
    addLocationPhotos,
    confirmLocationIfPinned,
    enterEquipmentDetails,
    enterStartWeather,
    joinAsLead,
} from '../flows/surveyor';
import { eventually, storageObjectBytes, storageObjects, surveyByAdminCode, surveyChildren } from '../support/emulators';
import { state } from '../support/world';

type StoredAsset = { sourceRef?: string; renderRef?: string | null; status?: string } | null | undefined;

function adminCode(): string {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    return state.adminCode;
}

/** Waits for a media asset to be ready, then checks its upload is in Firebase Storage. */
async function expectStored(read: () => Promise<StoredAsset>, what: string): Promise<void> {
    const asset = await eventually(read, (value) => {
        expect(value?.status).toEqual('ready');
    }, { timeoutMs: 60_000 });
    const ref = asset!.sourceRef!;
    // The Storage emulator only lists by folder.
    const objects = await storageObjects(ref.slice(0, ref.lastIndexOf('/') + 1));
    expect(objects.map((o) => o.name)).toContain(ref);
    const stored = objects.find((o) => o.name === ref)!;
    if (stored.size <= 0) throw new Error(`The ${what} in Firebase Storage is empty`);
    expect(stored.contentType).toMatch(/^image\//);
}

Given(
    /^an admin has set up the survey "([^"]*)" in "([^"]*)" with a red line boundary and lead surveyor "([^"]*)" pinned on it$/,
    (name: string, postcode: string, lead: string) => setUpSurvey({ name, postcode, lead, boundary: true }),
);

Then('the red line boundary is uploaded to Firebase Storage', () =>
    expectStored(async () => (await surveyByAdminCode(adminCode())).boundary as StoredAsset, 'red line boundary'),
);

When(/^the lead surveyor "(.*)" joins and enters the start weather$/, async (lead: string) => {
    await joinAsLead(lead);
    await enterStartWeather('18', 'Wet');
});

When('confirms their pinned location', confirmLocationIfPinned);

When('adds the front view and equipment photos from the photo library', addLocationPhotos);

When(/^enters the equipment details "(.*)" and "(.*)"$/, async (audio: string, video: string) => {
    await enterEquipmentDetails(audio, video, 'Spare batteries');
});

Then('the location photos are uploaded to Firebase Storage', async () => {
    const location = async () => (await surveyChildren(adminCode(), 'locations'))[0];
    await expectStored(async () => (await location())?.frontViewImage as StoredAsset, 'front view photo');
    await expectStored(async () => (await location())?.equipmentImage as StoredAsset, 'equipment photo');
});

/**
 * The metadata segments of a JPEG, up to the image data: a phone photo's EXIF
 * (GPS, camera, time), XMP and IPTC live here. Read independently of the app's
 * own stripping code, so the check doesn't share its bugs.
 */
function jpegMetadata(data: Uint8Array): { marker: number; payload: Uint8Array }[] {
    if (data[0] !== 0xff || data[1] !== 0xd8) throw new Error('The stored photo is not a JPEG');
    const segments: { marker: number; payload: Uint8Array }[] = [];
    for (let i = 2; i + 4 <= data.length;) {
        const marker = data[i + 1];
        if (data[i] !== 0xff || marker === 0xda) break;
        const length = (data[i + 2] << 8) | data[i + 3];
        segments.push({ marker, payload: data.subarray(i + 4, i + 2 + length) });
        i += 2 + length;
    }
    return segments;
}

Then('the location photos carry no location, camera or other personal metadata', async () => {
    const location = (await surveyChildren(adminCode(), 'locations'))[0] as Record<string, StoredAsset>;
    for (const field of ['frontViewImage', 'equipmentImage']) {
        const data = await storageObjectBytes(location[field]!.sourceRef!);
        // An orientation-only EXIF (6-byte header + 26-byte TIFF with one entry)
        // may remain; any other EXIF, XMP (APP1), IPTC (APP13) or comment may not.
        const leftover = jpegMetadata(data)
            .filter(({ marker, payload }) => [0xe1, 0xed, 0xfe].includes(marker) && !(
                marker === 0xe1 && Buffer.from(payload.subarray(0, 6)).toString('latin1') === 'Exif\0\0' && payload.length === 32
            ))
            .map(({ marker, payload }) => `${field}: 0x${marker.toString(16)} (${payload.length} bytes)`);
        expect(leftover).toEqual([]);
    }
});
