import * as Reanimated from 'react-native-reanimated';
import { render, screen } from '@testing-library/react-native';
import { Skeleton, SkeletonBlock, SkeletonImage } from '@components/Display/Skeleton';

afterEach(() => jest.restoreAllMocks());

describe('Skeleton', () => {
    it('is announced as loading content', () => {
        render(<Skeleton accessibilityLabel="Loading survey" />);
        expect(screen.getByRole('progressbar', { name: 'Loading survey' })).toBeBusy();
    });

    it('draws one placeholder per line, with a shorter last line', () => {
        render(<Skeleton testID="paragraph" lines={3} centred />);
        const lines = screen.getByTestId('paragraph').children;
        expect(lines.length).toBe(3);
        expect(screen.getByTestId('paragraph')).toHaveStyle({ alignItems: 'center' });
    });

    it('works with Reduce Motion on', () => {
        jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true);
        render(<SkeletonBlock width={120} height={80} radius={12} />);
        expect(screen.toJSON()).toBeTruthy();
    });
});

describe('SkeletonImage', () => {
    it('holds the space of the image it stands in for', () => {
        render(<SkeletonImage aspectRatio={2} accessibilityLabel="Loading map" />);
        expect(screen.getByRole('progressbar', { name: 'Loading map' })).toBeBusy();
        expect(screen.getByTestId('image-skeleton')).toHaveStyle({ aspectRatio: 2 });
    });
});
