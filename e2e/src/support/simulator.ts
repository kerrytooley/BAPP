import { execFileSync } from 'node:child_process';

/**
 * The iOS simulator the e2e run uses when IOS_DEVICE isn't set: a dedicated
 * "BAPP e2e" device, created once and then reused. Asked for a device that
 * doesn't exist, Appium creates a new simulator for every session (every
 * feature file) and deletes it afterwards, so each feature paid a cold boot
 * and its first scenario ran on a device that had never launched anything.
 * The runner clears this device's keychain and app data between scenarios.
 */

export const E2E_SIMULATOR_NAME = 'BAPP e2e';

interface SimDevice { name: string; udid: string; isAvailable: boolean }
interface SimRuntime { identifier: string; version: string; platform: string; isAvailable: boolean; supportedDeviceTypes?: { identifier: string; name: string; productFamily: string }[] }

const simctl = (...args: string[]) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8' });

function newestRuntime(): SimRuntime {
    const { runtimes } = JSON.parse(simctl('list', 'runtimes', '-j')) as { runtimes: SimRuntime[] };
    const ios = runtimes.filter((r) => r.platform === 'iOS' && r.isAvailable);
    if (ios.length === 0) throw new Error('[e2e] No iOS simulator runtime is installed (Xcode > Settings > Components).');
    const key = (v: string) => v.split('.').map((n) => n.padStart(4, '0')).join('.');
    return ios.sort((a, b) => key(b.version).localeCompare(key(a.version)))[0];
}

/** The highest-numbered plain iPhone (e.g. "iPhone 18 Pro" over "iPhone 18 Pro Max" or "iPhone 16e") the runtime supports. */
function iPhoneType(runtime: SimRuntime): string {
    const phones = (runtime.supportedDeviceTypes ?? []).filter((t) => /^iPhone \d+( Pro)?$/.test(t.name));
    const number = (name: string) => Number(/\d+/.exec(name)![0]) * 2 + (name.endsWith('Pro') ? 1 : 0);
    const best = phones.sort((a, b) => number(b.name) - number(a.name))[0];
    if (!best) throw new Error(`[e2e] The ${runtime.identifier} runtime has no iPhone simulator type.`);
    return best.identifier;
}

/** The dedicated simulator's udid and iOS version, creating it on first use. */
export function e2eSimulator(): { udid: string; version: string } {
    const runtime = newestRuntime();
    const { devices } = JSON.parse(simctl('list', 'devices', '-j')) as { devices: Record<string, SimDevice[]> };
    const existing = (devices[runtime.identifier] ?? []).find((d) => d.name === E2E_SIMULATOR_NAME && d.isAvailable);
    if (existing) return { udid: existing.udid, version: runtime.version };
    const udid = simctl('create', E2E_SIMULATOR_NAME, iPhoneType(runtime), runtime.identifier).trim();
    console.log(`[e2e] Created the "${E2E_SIMULATOR_NAME}" simulator (${runtime.version}, ${udid}).`);
    return { udid, version: runtime.version };
}
