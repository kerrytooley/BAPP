import { Before, Given, When } from '@wdio/cucumber-framework';
import { expect } from '@wdio/globals';

import { welcomeScreen } from '../screens/welcome.screen';
import { launchOnFreshDevice, stopApp } from '../support/app';
import { clearFirestore, countAuthUsers, loadRules, waitForNewSignIn, waitForSurveyToSync, type RulesSet } from '../support/emulators';
import { addLatency, loseSignal, resetNetwork, restoreSignal } from '../support/network';
import { resetState, state } from '../support/world';

/**
 * Launch the app as a new phone and wait until it has signed in anonymously, so
 * a scenario can then drop the signal knowing the phone already has a user. (A
 * phone whose very first launch is offline can't sign in until a later launch.)
 */
async function startOnNewPhone(): Promise<void> {
    // Stop the app before counting: at the start of a session it is still signing
    // in from its first launch, and that sign-in would be mistaken for the new one.
    await stopApp();
    let users = await countAuthUsers();
    for (let settled = false; !settled;) {
        await new Promise((r) => setTimeout(r, 1000));
        const now = await countAuthUsers();
        settled = now === users;
        users = now;
    }
    await launchOnFreshDevice();
    await waitForNewSignIn(users);
    await expect(welcomeScreen.joinAsAdmin()).toBeDisplayed();
}

// Each scenario starts with a good connection, an empty Firestore emulator, and
// the app launched as if on a new phone (no local data, signed out) on the
// welcome screen. This includes the first scenario, so nothing carries over
// from an earlier run.
//
// Scenarios run under the adoption rules (live while 1.0 and 1.1 coexist)
// unless tagged @membership-rules, or E2E_RULES=membership runs everything
// under the rules deployed at the switch-over.
Before(async (world: { pickle: { tags: readonly { name: string }[] } }) => {
    resetState();
    const tagged = world.pickle.tags.some((tag) => tag.name === '@membership-rules');
    const rules: RulesSet = tagged || process.env.E2E_RULES === 'membership' ? 'membership' : 'adoption';
    await loadRules(rules);
    await resetNetwork();
    await clearFirestore();
    await startOnNewPhone();
});

Given('the app is open on the welcome screen', async () => {
    await expect(welcomeScreen.joinAsAdmin()).toBeDisplayed();
});

// Models someone else picking up the survey on their own phone: once the first
// phone has synced, the app starts again with no local data, so the survey has
// to be fetched from Firebase rather than read from the device's cache.
When(/^the (?:admin|surveyor) opens the app on a different phone$/, async () => {
    if (!state.adminCode) throw new Error('No admin code was captured from the admin flow');
    await waitForSurveyToSync(state.adminCode);
    await startOnNewPhone();
});

Given('the phone loses signal', loseSignal);

When('the phone gets signal again', restoreSignal);

Given(/^the connection to Firebase has (\d+)ms of latency$/, (ms: string) => addLatency(Number(ms)));
