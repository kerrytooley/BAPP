import * as Reanimated from 'react-native-reanimated';
import { render, screen } from '@testing-library/react-native';
import { BatLoader } from '@components/Display/BatLoader';

// The bat is decorative, so it's hidden from assistive tech (and default queries).
const hidden = { includeHiddenElements: true };

const reduceMotion = (on: boolean) =>
    jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(on);

afterEach(() => jest.restoreAllMocks());

describe('BatLoader', () => {
    it('renders a bat with a sonar pulse', () => {
        reduceMotion(false);
        render(<BatLoader />);
        const loader = screen.getByTestId('bat-loader', hidden);
        expect(loader).toBeOnTheScreen();
        expect(loader.children.length).toBe(2);
    });

    it('drops the pulse and holds still when Reduce Motion is on', () => {
        reduceMotion(true);
        render(<BatLoader testID="still-bat" size={40} />);
        expect(screen.getByTestId('still-bat', hidden).children.length).toBe(1);
    });

    it('sizes its ring from the bat size', () => {
        reduceMotion(false);
        render(<BatLoader size={100} />);
        expect(screen.getByTestId('bat-loader', hidden)).toHaveStyle({ width: 140, height: 140 });
    });
});
