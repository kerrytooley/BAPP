import { fireEvent, screen } from '@testing-library/react-native';

interface PostcodeReplies {
    /** What a full postcode's centre is reported as. */
    centre?: { latitude: number; longitude: number } | null;
    /** The postcode reported nearest to a point. */
    nearest?: string | null;
}

export const jsonResponse = (body: unknown, status = 200) =>
    ({ ok: status < 400, status, json: async () => body }) as Response;

/** Answers postcodes.io requests; anything left out is "not found". */
export const mockPostcodes = ({ centre = null, nearest = null }: PostcodeReplies = {}) =>
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/postcodes?')) return jsonResponse({ result: nearest ? [{ postcode: nearest, latitude: 0, longitude: 0 }] : null });
        return centre ? jsonResponse({ result: { postcode: 'X', ...centre } }) : jsonResponse({ result: null }, 404);
    });

export const moveMap = (latitude: number, longitude: number, latitudeDelta = 0.005) =>
    fireEvent(screen.getByTestId('native-map'), 'cameraMove', { coordinates: { latitude, longitude }, latitudeDelta });

/** Opens the map from the form, moves it so the pin is on the point, and saves it. */
export async function markSite(latitude: number, longitude: number, openWith = 'mark-site') {
    fireEvent.press(screen.getByTestId(openWith));
    await screen.findByTestId('native-map');
    moveMap(latitude, longitude);
    fireEvent.press(screen.getByText('Use this location'));
}
