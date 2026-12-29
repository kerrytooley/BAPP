import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { UpdateRequired } from '@components/UpdateRequired';

describe('UpdateRequired', () => {
    it('explains, and opens the store when there is a link', () => {
        const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
        render(<UpdateRequired storeUrl="https://example.test/bapp" />);
        expect(screen.getByText('Update BAPP')).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Update'));
        expect(open).toHaveBeenCalledWith('https://example.test/bapp');
    });

    it('has no button without a link', () => {
        render(<UpdateRequired storeUrl={null} />);
        expect(screen.queryByText('Update')).toBeNull();
    });
});
