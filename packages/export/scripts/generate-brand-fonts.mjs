// Subsets the app's fonts and bakes them into src/html/brand-fonts.generated.ts,
// so the report carries BAPP's typefaces without needing a network connection.
//
// Usage: pnpm --filter @bapp/export generate:fonts
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';

const requireFromApp = createRequire(new URL('../../../apps/mobile/package.json', import.meta.url));
const htmlDir = new URL('../src/html/', import.meta.url);

const range = (from, to) =>
    Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i)).join('');
const LATIN = range(0x20, 0x7e) + range(0xa0, 0x17f) + '\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026';

const FONTS = [
    { family: 'BAPP Wordmark', weight: 700, pkg: 'oleo-script', file: '700Bold/OleoScript_700Bold.ttf', text: 'BAPP' },
    { family: 'BAPP Title', weight: 400, pkg: 'archivo-black', file: '400Regular/ArchivoBlack_400Regular.ttf', text: LATIN },
    { family: 'BAPP Body', weight: 400, pkg: 'open-sans', file: '400Regular/OpenSans_400Regular.ttf', text: LATIN },
    { family: 'BAPP Body', weight: 600, pkg: 'open-sans', file: '600SemiBold/OpenSans_600SemiBold.ttf', text: LATIN },
];

const faces = [];
for (const { family, weight, pkg, file, text } of FONTS) {
    const source = readFileSync(requireFromApp.resolve(`@expo-google-fonts/${pkg}/${file}`));
    const woff2 = await subsetFont(source, text, { targetFormat: 'woff2' });
    console.log(`${file}: ${source.length} -> ${woff2.length} bytes`);
    faces.push(
        `@font-face{font-family:'${family}';font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${woff2.toString('base64')}) format('woff2');}`,
    );
}

writeFileSync(
    new URL('brand-fonts.generated.ts', htmlDir),
    `/**
 * AUTO-GENERATED — DO NOT EDIT BY HAND.
 *
 * Latin subsets of the app's fonts as \`@font-face\` rules. They are licensed
 * under the SIL Open Font License; see brand-fonts.LICENSE.txt. Regenerate with:
 *
 *   pnpm --filter @bapp/export generate:fonts
 */
export const BRAND_FONT_FACES = ${JSON.stringify(faces.join('\n'))};
`,
);

const licences = [...new Set(FONTS.map((font) => font.pkg))].map((pkg) =>
    readFileSync(requireFromApp.resolve(`@expo-google-fonts/${pkg}/LICENSE_FONT`), 'utf8').trim(),
);
writeFileSync(new URL('brand-fonts.LICENSE.txt', htmlDir), `${licences.join(`\n\n${'='.repeat(72)}\n\n`)}\n`);
