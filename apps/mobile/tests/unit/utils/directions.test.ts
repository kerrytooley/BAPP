import { destinationOf, directionsUrl, geoUrl } from '@utils/directions';

const PIN = { latitude: 51.4545, longitude: -2.5879 };
const pinned = { pin: PIN };
const postcode = { postcode: 'SW1A 1AA' };

describe('destinationOf', () => {
    it('uses the pin over the postcode', () => {
        expect(destinationOf({ sitePin: PIN, postcode: 'SW1A 1AA' })).toEqual(pinned);
    });

    it('uses the postcode when there is no pin', () => {
        expect(destinationOf({ sitePin: null, postcode: ' SW1A 1AA ' })).toEqual(postcode);
    });

    it.each([null, '', '  '])('has nowhere to go without a pin or postcode (%p)', (blank) => {
        expect(destinationOf({ sitePin: null, postcode: blank })).toBeNull();
    });
});

describe('directionsUrl', () => {
    it('sends each app to the exact pin', () => {
        expect(directionsUrl('Apple Maps', pinned)).toBe('https://maps.apple.com/?daddr=51.454500%2C-2.587900&dirflg=d');
        expect(directionsUrl('Google Maps', pinned)).toBe('https://www.google.com/maps/dir/?api=1&destination=51.454500%2C-2.587900');
        expect(directionsUrl('Waze', pinned)).toBe('https://waze.com/ul?ll=51.454500%2C-2.587900&navigate=yes');
    });

    it('sends each app to the postcode', () => {
        expect(directionsUrl('Apple Maps', postcode)).toBe('https://maps.apple.com/?daddr=SW1A%201AA&dirflg=d');
        expect(directionsUrl('Google Maps', postcode)).toBe('https://www.google.com/maps/dir/?api=1&destination=SW1A%201AA');
        expect(directionsUrl('Waze', postcode)).toBe('https://waze.com/ul?q=SW1A%201AA&navigate=yes');
    });

    it('keeps free text in the postcode out of the rest of the link', () => {
        expect(directionsUrl('Waze', { postcode: 'A&navigate=no#x' })).toBe('https://waze.com/ul?q=A%26navigate%3Dno%23x&navigate=yes');
    });
});

describe('geoUrl', () => {
    it('marks the pin, or searches for the postcode', () => {
        expect(geoUrl(pinned)).toBe('geo:51.454500,-2.587900?q=51.454500%2C-2.587900');
        expect(geoUrl(postcode)).toBe('geo:0,0?q=SW1A%201AA');
    });

    it('writes a longitude beside the Greenwich meridian as a plain decimal', () => {
        expect(geoUrl({ pin: { latitude: 51.4779, longitude: 0.0000001 } })).toBe('geo:51.477900,0.000000?q=51.477900%2C0.000000');
    });
});
