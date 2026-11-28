import { gridColumns, isWideLayout } from '@utils/layout';

describe('layout', () => {
    it('treats phones as narrow and tablets as wide', () => {
        expect(isWideLayout(390)).toBe(false);
        expect(isWideLayout(768)).toBe(true);
    });

    it('uses 2 columns on phones, 3 on portrait tablets and 4 on landscape tablets', () => {
        expect(gridColumns(390)).toBe(2);
        expect(gridColumns(768)).toBe(3);
        expect(gridColumns(1024)).toBe(4);
    });
});
