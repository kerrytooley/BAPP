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
import { eventually, storageObjects, surveyByAdminCode, surveyChildren } from '../support/emulators';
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
