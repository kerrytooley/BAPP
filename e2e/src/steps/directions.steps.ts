import { After, Then, When } from '@wdio/cucumber-framework';
import { expect } from '@wdio/globals';

import { directions } from '../screens/directions.screen';
import { tap } from '../support/actions';
import { closeMaps, returnToApp, waitForMapsInFront } from '../support/app';

After({ tags: '@opens-maps' }, closeMaps);

Then('directions are offered to the exact site', async () => {
    await expect(directions.button()).toBeDisplayed();
    await expect(directions.postcodeOnly()).not.toBeDisplayed();
});

Then('directions are offered to the postcode only', async () => {
    await expect(directions.button()).toBeDisplayed();
    await expect(directions.postcodeOnly()).toBeDisplayed();
});

When('they ask for directions', () => tap(directions.button()));

Then("the phone's maps app opens", waitForMapsInFront);

When('they go back to BAPP', returnToApp);
