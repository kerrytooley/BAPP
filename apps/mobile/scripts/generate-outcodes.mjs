// Generates src/data/outcodes.json: a representative [lat, lng] for each postcode
// area ("SW1A") in Great Britain, used to calculate sunset and sunrise offline.
//
// Source: OS Code-Point Open, CSV, https://osdatahub.os.uk/downloads/open/CodePointOpen
// (Open Government Licence; the credits the licence requires are in the root README).
// It has no Northern Ireland postcodes: those aren't openly licensed.
//
// Usage: node scripts/generate-outcodes.mjs <path to codepo_gb.zip>   (needs `unzip`)
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import proj4 from 'proj4';

const zip = process.argv[2];
if (!zip) {
    console.error('Usage: node scripts/generate-outcodes.mjs <path to codepo_gb.zip>');
    process.exit(1);
}
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/outcodes.json');

const BRITISH_NATIONAL_GRID = '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 '
    + '+ellps=airy +towgs84=446.448,-125.157,542.06,0.15,0.247,0.842,-20.489 +units=m +no_defs';
/** Positional quality 90: the postcode has no location. */
const NO_LOCATION = '90';

const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const csv = execFileSync('unzip', ['-p', zip, '*/CSV/*.csv'], { encoding: 'utf8', maxBuffer: 1024 ** 3 });

const byOutcode = new Map();
for (const line of csv.split('\n')) {
    if (!line.trim()) continue;
    const [postcode, quality, easting, northing] = line.split(',');
    if (quality === NO_LOCATION) continue;
    const outcode = postcode.replace(/["\s]/g, '').slice(0, -3);
    const points = byOutcode.get(outcode) ?? { eastings: [], northings: [] };
    points.eastings.push(Number(easting));
    points.northings.push(Number(northing));
    byOutcode.set(outcode, points);
}

const rows = [...byOutcode].sort(([a], [b]) => (a < b ? -1 : 1)).map(([outcode, { eastings, northings }]) => {
    // The median, so a few remote postcodes don't drag the point away from most of them.
    const [lng, lat] = proj4(BRITISH_NATIONAL_GRID, 'WGS84', [median(eastings), median(northings)]);
    return `  ${JSON.stringify(outcode)}: [${lat.toFixed(3)}, ${lng.toFixed(3)}]`.replace(/(\.\d*?)0+(?=[,\]])/g, '$1').replace(/\.(?=[,\]])/g, '');
});
writeFileSync(out, `{\n${rows.join(',\n')}\n}\n`);
console.log(`Wrote ${rows.length} outcodes to ${out}`);
