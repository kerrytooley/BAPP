import { openingView, placementHint } from '@utils/sitePin';
import { mockPostcodes } from '../../helpers/sitePin';

const PIN = { latitude: 51.4545, longitude: -2.5879 };

describe('openingView', () => {
    it('opens on the saved pin without looking anything up', async () => {
        const fetchMock = mockPostcodes();
        fetchMock.mockClear();
        expect((await openingView(PIN, 'SW1A 1AA')).centre).toEqual(PIN);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('gets less precise as less is known about the postcode', async () => {
        mockPostcodes({ centre: PIN });
        const exact = await openingView(null, 'BS1 6WS');
        expect(exact.centre).toEqual(PIN);

        mockPostcodes();
        const area = await openingView(null, 'BS1 6WS');
        expect(area.centre.latitude).toBeCloseTo(51.453);
        const ni = await openingView(null, 'BT1 1AA');
        const uk = await openingView(null, '');

        const zooms = [exact, area, ni, uk].map((v) => v.zoom);
        expect(zooms).toEqual([...zooms].sort((a, b) => b - a));
        expect(new Set(zooms).size).toBe(4);
    });
});

describe('placementHint', () => {
    const opening = { centre: PIN, zoom: 16 };
    const moved = { latitude: PIN.latitude + 0.001, longitude: PIN.longitude };

    it.each([
        ['before the map reports anything', null, /^Move the map/],
        ['when the map has only settled', { centre: { ...PIN, latitude: PIN.latitude + 0.00001 }, latitudeSpan: 0.005 }, /^Move the map/],
        ['when too far out', { centre: moved, latitudeSpan: 0.05 }, /^Zoom in/],
    ])('holds the admin back %s', (_case, region, hint) => {
        expect(placementHint(opening, region)).toMatch(hint);
    });

    it.each([
        ['north', moved],
        ['east', { latitude: PIN.latitude, longitude: PIN.longitude + 0.001 }],
    ])('is satisfied once moved %s, close in', (_direction, centre) => {
        expect(placementHint(opening, { centre, latitudeSpan: 0.005 })).toBeNull();
    });
});
