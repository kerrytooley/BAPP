import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BAT_SVG, BRAND_COLOURS, LOGO_SVG } from '../brand';

const app = (path: string) =>
  readFileSync(new URL(`../../../../../apps/mobile/${path}`, import.meta.url), 'utf8');

describe('brand', () => {
  it('uses the app theme colours', () => {
    const theme = app('src/theme/colours.ts');
    for (const [name, value] of Object.entries(BRAND_COLOURS)) {
      expect(theme).toMatch(new RegExp(`\\b${name}: '${value}'`));
    }
  });

  it('uses the app logo and bat artwork', () => {
    expect(LOGO_SVG).toBe(app('assets/illustrations/logo.svg').trim());
    expect(BAT_SVG).toBe(app('assets/illustrations/bat.svg').trim());
  });
});
