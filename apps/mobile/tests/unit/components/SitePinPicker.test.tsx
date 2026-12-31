import { Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SitePinPicker } from '@components/Location/SitePinPicker';
import { mockPostcodes, moveMap } from '../../helpers/sitePin';

const CENTRE = { latitude: 51.4545, longitude: -2.5879 };
const onSave = jest.fn();
const onCancel = jest.fn();

const open = () => render(<SitePinPicker visible pin={null} postcode="BS1 6WS" onSave={onSave} onCancel={onCancel} />);

beforeEach(() => {
    jest.clearAllMocks();
    mockPostcodes({ centre: CENTRE });
});

describe('SitePinPicker', () => {
    it.each([['ios', 'apple'], ['android', 'google']] as const)('opens a satellite map at the postcode on %s', async (os, provider) => {
        const platform = jest.replaceProperty(Platform, 'OS', os);
        open();
        const map = await screen.findByTestId('native-map');
        expect(map.props).toMatchObject({ provider, properties: { mapType: 'HYBRID' }, cameraPosition: { coordinates: CENTRE } });
        platform.restore();
    });

    it('saves where the map ends up, once it is moved and close enough', async () => {
        open();
        await screen.findByTestId('native-map');
        const use = () => screen.getByRole('button', { name: 'Use this location' });

        moveMap(CENTRE.latitude, CENTRE.longitude);
        expect(use()).toBeDisabled();
        moveMap(51.46, -2.59, 0.5);
        expect(use()).toBeDisabled();
        expect(screen.getByText(/^Zoom in closer/)).toBeOnTheScreen();
        moveMap(51.46, -2.59);
        fireEvent.press(use());
        expect(onSave).toHaveBeenCalledWith({ latitude: 51.46, longitude: -2.59 });
    });

    it('never hands the map a new position while it is being moved', async () => {
        open();
        const before = (await screen.findByTestId('native-map')).props.cameraPosition;
        moveMap(51.46, -2.59);
        expect(screen.getByTestId('native-map').props.cameraPosition).toBe(before);
    });

    it('can be cancelled while the postcode is still being looked up', async () => {
        jest.spyOn(global, 'fetch').mockReturnValue(new Promise(() => { }));
        open();
        await act(async () => { });
        expect(screen.queryByTestId('native-map')).toBeNull();
        fireEvent.press(screen.getByText('Cancel'));
        expect(onCancel).toHaveBeenCalled();
    });
});
