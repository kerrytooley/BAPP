import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';
import { DirectionsButton } from '@components/Location/DirectionsButton';

const mockShowActionSheet = jest.fn();
jest.mock('@expo/react-native-action-sheet', () => ({
    useActionSheet: () => ({ showActionSheetWithOptions: mockShowActionSheet }),
}));

const pinned = { sitePin: { latitude: 51.4545, longitude: -2.5879 }, postcode: 'BS1 6WS' };
const postcodeOnly = { sitePin: null, postcode: 'BS1 6WS' };
const NOTE = 'Goes to the postcode, not the exact site.';

const openURL = jest.spyOn(Linking, 'openURL');
const canOpenURL = jest.spyOn(Linking, 'canOpenURL');
const install = (...schemes: string[]) =>
    canOpenURL.mockImplementation(async (url) => schemes.some((scheme) => url.startsWith(scheme)));

const pressDirections = () => act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Directions' }));
});
const choose = (index: number) => act(async () => {
    mockShowActionSheet.mock.calls[0][1](index);
});

beforeEach(() => {
    mockShowActionSheet.mockReset();
    openURL.mockReset().mockResolvedValue(undefined);
    install();
});

describe('DirectionsButton', () => {
    it('only warns that directions are approximate when there is no pin', () => {
        const { rerender } = render(<DirectionsButton survey={postcodeOnly} />);
        expect(screen.getByText(NOTE)).toBeOnTheScreen();
        rerender(<DirectionsButton survey={pinned} />);
        expect(screen.queryByText(NOTE)).toBeNull();
    });

    describe('on iPhone', () => {
        it('goes straight to Apple Maps when no other maps app is installed', async () => {
            render(<DirectionsButton survey={pinned} />);
            await pressDirections();
            expect(mockShowActionSheet).not.toHaveBeenCalled();
            expect(openURL).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/maps\.apple\.com\/\?daddr=51\.454500/));
        });

        it('offers the installed apps, and opens the one chosen', async () => {
            install('waze');
            render(<DirectionsButton survey={pinned} />);
            await pressDirections();
            expect(mockShowActionSheet.mock.calls[0][0]).toMatchObject({
                options: ['Apple Maps', 'Waze', 'Cancel'],
                cancelButtonIndex: 2,
            });
            expect(openURL).not.toHaveBeenCalled();
            await choose(1);
            expect(openURL).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/waze\.com/));
        });

        it('opens nothing when cancelled', async () => {
            install('comgooglemaps', 'waze');
            render(<DirectionsButton survey={pinned} />);
            await pressDirections();
            await choose(3);
            expect(openURL).not.toHaveBeenCalled();
        });

        it('still offers Apple Maps when the other apps cannot be checked for', async () => {
            canOpenURL.mockRejectedValue(new Error('not allowed'));
            render(<DirectionsButton survey={pinned} />);
            await pressDirections();
            expect(openURL).toHaveBeenCalledWith(expect.stringContaining('maps.apple.com'));
        });
    });

    describe('on Android', () => {
        const os = Platform.OS;
        beforeEach(() => { Platform.OS = 'android'; });
        afterEach(() => { Platform.OS = os; });

        it("leaves the choice of app to the phone", async () => {
            render(<DirectionsButton survey={postcodeOnly} />);
            await pressDirections();
            expect(openURL.mock.calls).toEqual([['geo:0,0?q=BS1%206WS']]);
            expect(mockShowActionSheet).not.toHaveBeenCalled();
        });

        it('falls back to Google Maps on the web when there is no maps app', async () => {
            openURL.mockRejectedValueOnce(new Error('No Activity found'));
            render(<DirectionsButton survey={pinned} />);
            await pressDirections();
            expect(openURL).toHaveBeenLastCalledWith(expect.stringContaining('www.google.com/maps/dir'));
            expect(screen.queryByText("Couldn't open maps")).toBeNull();
        });
    });

    it('says when maps could not be opened, without logging where the site is', async () => {
        openURL.mockRejectedValue(new Error('Unable to open https://maps.apple.com/?daddr=51.454500'));
        const logs = (['log', 'warn', 'error'] as const).map((level) => jest.spyOn(console, level));
        logs.forEach((log) => log.mockClear());
        render(<DirectionsButton survey={pinned} />);
        await pressDirections();
        expect(screen.getByText("Couldn't open maps")).toBeOnTheScreen();
        expect(JSON.stringify(logs.flatMap((log) => log.mock.calls.map(String)))).not.toContain('51.4545');
        fireEvent.press(screen.getByRole('button', { name: 'OK' }));
        await waitFor(() => expect(screen.queryByText("Couldn't open maps")).toBeNull());
    });
});
