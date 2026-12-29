import { render, screen, fireEvent, within } from '@testing-library/react-native';
import { BatGrid } from '@components/Display/BatGrid';
import { Bat } from '@components/Display/BatItem';

const bats: Bat[] = [
    { id: 'noctule', species: 'Noctule', abr: 'Noc', group: 'Nyctalus', frequencyRange: '20-45 kHz', info: 'A large, fast-flying bat.' },
    { id: 'common-pip', species: 'Common Pipistrelle', abr: 'CP', group: 'Pipistrelle', frequencyRange: '45-70 kHz', info: 'A small, common bat.' },
];

// The picks in the Recently used section, in order (each bat tile also has a "Bat Info" button).
const recentPicks = () =>
    within(screen.getByTestId('recently-used'))
        .getAllByRole('button')
        .map((button) => button.props.accessibilityLabel)
        .filter((label) => label !== 'Bat Info');

describe('BatGrid', () => {
    it('renders one item per bat', () => {
        render(<BatGrid bats={bats} isLoading={false} onPress={jest.fn()} />);
        expect(screen.getByText('Noctule')).toBeOnTheScreen();
        expect(screen.getByText('Common Pipistrelle')).toBeOnTheScreen();
    });

    it('forwards the bat species when an item is pressed', () => {
        const onPress = jest.fn();
        render(<BatGrid bats={bats} isLoading={false} onPress={onPress} />);
        fireEvent.press(screen.getByLabelText('Common Pipistrelle'));
        expect(onPress).toHaveBeenCalledWith('Common Pipistrelle');
    });

    it('forwards the group name when a group button is pressed', () => {
        const onPress = jest.fn();
        render(<BatGrid bats={bats} isLoading={false} onPress={onPress} />);
        fireEvent.press(screen.getByText('Pipistrelle'));
        expect(onPress).toHaveBeenCalledWith('Pipistrelle');
    });

    describe('Recently used', () => {
        it('is hidden until something has been recorded', () => {
            render(<BatGrid bats={bats} isLoading={false} onPress={jest.fn()} recent={[]} />);
            expect(screen.queryByText('Recently used')).toBeNull();
            expect(screen.queryByTestId('recently-used')).toBeNull();
        });

        it('lists recent bats and group picks in order above the groups', () => {
            render(<BatGrid bats={bats} isLoading={false} onPress={jest.fn()} recent={['Noctule', 'Unknown', 'Common Pipistrelle', 'Pipistrelle']} />);
            expect(within(screen.getByTestId('recently-used')).getByText('Recently used')).toBeOnTheScreen();
            expect(recentPicks()).toEqual(['Noctule', 'Unknown', 'Common Pipistrelle', 'Pipistrelle']);
            // The groups below are unchanged, so each recent bat is shown twice.
            expect(screen.getAllByLabelText('Noctule')).toHaveLength(2);
        });

        it('shows at most six, skipping species it does not know', () => {
            const many = ['Barbastelle', 'Noctule', 'Myotis', 'Nyctalus', 'Horseshoe', 'Other', 'Long-eared', 'Unknown', 'Pipistrelle'];
            render(<BatGrid bats={bats} isLoading={false} onPress={jest.fn()} recent={many} />);
            expect(recentPicks()).toEqual(['Noctule', 'Myotis', 'Nyctalus', 'Horseshoe', 'Other', 'Long-eared']);
        });

        it('forwards the species when a recent entry is pressed', () => {
            const onPress = jest.fn();
            render(<BatGrid bats={bats} isLoading={false} onPress={onPress} recent={['Common Pipistrelle', 'Unknown']} />);
            fireEvent.press(screen.getByTestId('Recently used Common Pipistrelle'));
            fireEvent.press(screen.getByTestId('Recently used Unknown'));
            expect(onPress.mock.calls).toEqual([['Common Pipistrelle'], ['Unknown']]);
        });
    });
});
