import { isBelowMinimum } from '@services/appVersion';

describe('isBelowMinimum', () => {
    it('compares dotted versions numerically', () => {
        expect(isBelowMinimum('1.0.0', '1.1.0')).toBe(true);
        expect(isBelowMinimum('1.1.0', '1.1.0')).toBe(false);
        expect(isBelowMinimum('1.10.0', '1.9.0')).toBe(false);
        expect(isBelowMinimum('1.1', '1.1.0')).toBe(false);
        expect(isBelowMinimum('2.0.0', '1.99.99')).toBe(false);
        expect(isBelowMinimum('1.1.0', '1.1.1')).toBe(true);
    });

    // Only a confident "too old" blocks the app.
    it("doesn't block when either version is missing or malformed", () => {
        expect(isBelowMinimum('1.0.0', null)).toBe(false);
        expect(isBelowMinimum(null, '1.1.0')).toBe(false);
        expect(isBelowMinimum('1.0.0', 'soon')).toBe(false);
        expect(isBelowMinimum('beta', '1.1.0')).toBe(false);
    });
});
