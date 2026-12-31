import { Given, Then } from '@wdio/cucumber-framework';

import { seedSurvey } from '../support/seed';
import { expectSameShapeAsSeeded } from '../support/survey-shape';

// Surveys that "have been set up" are written straight into the emulators as
// an admin's phone leaves them (see support/seed.ts); the scenario then starts
// on a phone that has never seen the survey. "An admin has set up the
// survey ..." still sets one up through the app.

Given(
    /^the survey "([^"]*)" in "([^"]*)" with lead surveyor "([^"]*)" has been set up$/,
    async (name: string, postcode: string, lead: string) => {
        await seedSurvey({ name, postcode, lead });
    },
);

Given(
    /^the survey "([^"]*)" in "([^"]*)" has been set up with a red line boundary and lead surveyor "([^"]*)" pinned on it$/,
    async (name: string, postcode: string, lead: string) => {
        await seedSurvey({ name, postcode, lead, boundary: true });
    },
);

Given(
    /^the survey "([^"]*)" in "([^"]*)" with lead surveyor "([^"]*)" has been set up, scheduled a year from today starting at "([^"]*)" with sunset at "([^"]*)" and ending at "([^"]*)"$/,
    async (name: string, postcode: string, lead: string, start: string, sunset: string, end: string) => {
        await seedSurvey({ name, postcode, lead, schedule: { start, sunset, end } });
    },
);

Then('the saved survey has the same shape as a seeded one', expectSameShapeAsSeeded);
