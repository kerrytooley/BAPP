import { findPostcode, nearestPostcode } from '@services/postcodeLookup';
import { jsonResponse } from '../../helpers/sitePin';

const fetchMock = jest.spyOn(global, 'fetch');
const reply = (body: unknown, status = 200) => fetchMock.mockResolvedValue(jsonResponse(body, status));
const PIN = { latitude: 51.4545, longitude: -2.5879 };

beforeEach(() => fetchMock.mockReset());

describe('findPostcode', () => {
    it("gives a full postcode's centre", async () => {
        reply({ result: { postcode: 'BS1 6WS', ...PIN } });
        expect(await findPostcode(' bs1 6ws ')).toEqual(PIN);
        expect(fetchMock).toHaveBeenCalledWith('https://api.postcodes.io/postcodes/bs1%206ws', expect.anything());
    });

    it.each(['', 'BS1', 'BT1 1AA'])('sends nothing for "%s"', async (postcode) => {
        expect(await findPostcode(postcode)).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('gives nothing for a postcode without a location', async () => {
        reply({ result: { postcode: 'BS1 6WS', latitude: null, longitude: null } });
        expect(await findPostcode('BS1 6WS')).toBeNull();
    });
});

describe('nearestPostcode', () => {
    it('asks for the closest postcode to the point', async () => {
        reply({ result: [{ postcode: 'BS1 6WS', ...PIN }] });
        expect(await nearestPostcode(PIN)).toBe('BS1 6WS');
        const url = new URL(String(fetchMock.mock.calls[0][0]));
        expect(Object.fromEntries(url.searchParams)).toEqual({ lat: '51.4545', lon: '-2.5879', limit: '1', radius: '2000' });
    });

    it.each([
        ['nothing is nearby', { result: null }, 200],
        ['the closest is in Northern Ireland', { result: [{ postcode: 'BT1 1AA', ...PIN }] }, 200],
        ['the service fails', { error: 'down' }, 500],
    ])('gives nothing when %s', async (_case, body, status) => {
        reply(body, status);
        expect(await nearestPostcode(PIN)).toBeNull();
    });

    it('gives nothing with no signal, and logs nothing that could reveal the site', async () => {
        const log = jest.spyOn(console, 'error');
        log.mockClear();
        fetchMock.mockRejectedValue(new TypeError('Network request failed'));
        expect(await nearestPostcode(PIN)).toBeNull();
        expect(log).not.toHaveBeenCalled();
    });

    it('gives up on a slow reply', async () => {
        jest.useFakeTimers();
        fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
            init!.signal!.addEventListener('abort', () => reject(new Error('aborted')));
        }));
        const result = nearestPostcode(PIN);
        jest.advanceTimersByTime(5000);
        jest.useRealTimers();
        expect(await result).toBeNull();
    });
});
