import { AccessibilityInfo, Pressable, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { LoadingOverlayProvider, useLoadingOverlay } from '@services/LoadingOverlayProvider';
import { LOADING_MIN_VISIBLE_MS, LOADING_SHOW_DELAY_MS } from '../../../src/hooks/useDelayedVisibility';

/** Ends each loader request, in the order they were made. */
const hides: Array<() => void> = [];

/** Requests the loader with `message` on each tap. */
function Requester({ message }: { message: string }) {
    const { show } = useLoadingOverlay();
    return (
        <Pressable accessibilityRole="button" onPress={() => hides.push(show(message))}>
            <Text>{`Start ${message}`}</Text>
        </Pressable>
    );
}

const overlay = () => screen.queryByTestId('loading-overlay');
const passTime = (ms: number) => act(() => jest.advanceTimersByTime(ms));

describe('LoadingOverlayProvider', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        hides.length = 0;
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('renders its children', () => {
        render(<LoadingOverlayProvider><Text>Screen</Text></LoadingOverlayProvider>);
        expect(screen.getByText('Screen')).toBeOnTheScreen();
        expect(overlay()).not.toBeOnTheScreen();
    });

    it('shows the loader with the message after the delay and hides it when the work ends', () => {
        render(<LoadingOverlayProvider><Requester message="Creating survey…" /></LoadingOverlayProvider>);
        fireEvent.press(screen.getByText('Start Creating survey…'));
        expect(overlay()).not.toBeOnTheScreen();

        passTime(LOADING_SHOW_DELAY_MS);
        expect(overlay()).toBeOnTheScreen();
        expect(screen.getByText('Creating survey…')).toBeOnTheScreen();

        act(() => hides[0]());
        passTime(LOADING_MIN_VISIBLE_MS);
        expect(overlay()).not.toBeOnTheScreen();
    });

    it('stays up until every request has ended, showing the newest message', () => {
        render(
            <LoadingOverlayProvider>
                <Requester message="Saving location…" />
                <Requester message="Uploading photo…" />
            </LoadingOverlayProvider>,
        );
        fireEvent.press(screen.getByText('Start Saving location…'));
        fireEvent.press(screen.getByText('Start Uploading photo…'));
        passTime(LOADING_SHOW_DELAY_MS);
        expect(screen.getByLabelText('Uploading photo…')).toBeOnTheScreen();

        act(() => hides[1]());
        passTime(LOADING_MIN_VISIBLE_MS);
        expect(screen.getByLabelText('Saving location…')).toBeOnTheScreen();

        act(() => hides[0]());
        passTime(LOADING_MIN_VISIBLE_MS);
        expect(overlay()).not.toBeOnTheScreen();
    });

    it('announces the message to screen readers and reports itself as busy', () => {
        const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
        render(<LoadingOverlayProvider><Requester message="Joining survey…" /></LoadingOverlayProvider>);
        fireEvent.press(screen.getByText('Start Joining survey…'));
        passTime(LOADING_SHOW_DELAY_MS);
        expect(announce).toHaveBeenCalledWith('Joining survey…');
        expect(screen.getByRole('progressbar', { name: 'Joining survey…' })).toBeBusy();
    });

    it('is a harmless no-op outside a provider', () => {
        render(<Requester message="Orphan…" />);
        fireEvent.press(screen.getByText('Start Orphan…'));
        expect(() => hides[0]()).not.toThrow();
    });
});
