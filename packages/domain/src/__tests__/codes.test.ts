import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateSurveyCode, normalizeSurveyCode, randomHex } from '../codes';

describe('generateSurveyCode', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is six lowercase alphanumerics', () => {
    for (let i = 0; i < 200; i++) expect(generateSurveyCode()).toMatch(/^[a-z0-9]{6}$/);
  });

  // Codes are credentials: they must come from the platform CSPRNG, not Math.random.
  it('draws from crypto.getRandomValues, never Math.random', () => {
    const random = vi.spyOn(Math, 'random');
    const getRandomValues = vi.spyOn(globalThis.crypto, 'getRandomValues');
    generateSurveyCode();
    expect(getRandomValues).toHaveBeenCalled();
    expect(random).not.toHaveBeenCalled();
  });

  it('refuses to generate a code without a CSPRNG', () => {
    vi.spyOn(globalThis, 'crypto', 'get').mockReturnValue(undefined as unknown as Crypto);
    expect(() => generateSurveyCode()).toThrow(/random/i);
  });

  it('covers the whole alphabet without bias toward early characters', () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 6000; i++) {
      for (const ch of generateSurveyCode()) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    expect(counts.size).toBe(36);
    // 36000 draws, 1000 expected per character: rejection sampling keeps every
    // character well inside ±25%.
    for (const n of counts.values()) {
      expect(n).toBeGreaterThan(750);
      expect(n).toBeLessThan(1250);
    }
  });
});

describe('randomHex', () => {
  it('returns the requested number of random bytes as hex', () => {
    expect(randomHex(12)).toMatch(/^[0-9a-f]{24}$/);
    expect(randomHex(12)).not.toBe(randomHex(12));
  });
});

describe('normalizeSurveyCode', () => {
  it('trims and lowercases', () => {
    expect(normalizeSurveyCode('  AbC123 ')).toBe('abc123');
  });
});
