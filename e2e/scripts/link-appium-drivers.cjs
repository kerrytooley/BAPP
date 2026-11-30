// Appium discovers drivers only in e2e/node_modules (its APPIUM_HOME), but the
// workspace's hoisted pnpm linker may place them at the repo root. Link any
// hoisted driver back here so Appium finds it. This replaces
// `appium driver install`, which runs npm inside this pnpm-managed folder and
// corrupts the dependency tree.
const fs = require('node:fs');
const path = require('node:path');

const DRIVERS = ['appium-xcuitest-driver', 'appium-uiautomator2-driver'];
const local = path.join(__dirname, '..', 'node_modules');
let linked = false;

for (const name of DRIVERS) {
    const target = path.join(local, name);
    if (fs.existsSync(target)) continue;
    // A dangling link from an earlier install would make symlinkSync throw.
    fs.rmSync(target, { force: true });
    let resolved;
    try {
        resolved = path.dirname(require.resolve(`${name}/package.json`, { paths: [path.join(__dirname, '..')] }));
    } catch {
        console.warn(`[e2e] ${name} is not installed; run pnpm install`);
        continue;
    }
    fs.mkdirSync(local, { recursive: true });
    fs.symlinkSync(path.relative(local, resolved), target, 'dir');
    console.log(`[e2e] Linked ${name} for Appium`);
    linked = true;
}

// Appium caches its driver list; drop it so the new links are picked up.
if (linked) fs.rmSync(path.join(local, '.cache', 'appium'), { recursive: true, force: true });
