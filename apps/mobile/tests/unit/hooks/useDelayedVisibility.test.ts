import { act, renderHook } from '@testing-library/react-native';
import {
    LOADING_MIN_VISIBLE_MS,
    LOADING_SHOW_DELAY_MS,
    useDelayedVisibility,
} from '../../../src/hooks/useDelayedVisibility';

describe('useDelayedVisibility', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    const renderVisibility = (active: boolean) =>
        renderHook(({ busy }: { busy: boolean }) => useDelayedVisibility(busy), { initialProps: { busy: active } });

    it('stays hidden while nothing is happening', () => {
        const { result } = renderVisibility(false);
        act(() => jest.advanceTimersByTime(5000));
        expect(result.current).toBe(false);
    });

    it('shows once work has run past the delay', () => {
        const { result } = renderVisibility(true);
        act(() => jest.advanceTimersByTime(LOADING_SHOW_DELAY_MS - 1));
        expect(result.current).toBe(false);
        act(() => jest.advanceTimersByTime(1));
        expect(result.current).toBe(true);
    });

    it('never shows for work that finishes within the delay', () => {
        const { result, rerender } = renderVisibility(true);
        act(() => jest.advanceTimersByTime(LOADING_SHOW_DELAY_MS - 50));
        rerender({ busy: false });
        act(() => jest.advanceTimersByTime(5000));
        expect(result.current).toBe(false);
    });

    it('stays visible for the minimum time once shown, then hides', () => {
        const { result, rerender } = renderVisibility(true);
        act(() => jest.advanceTimersByTime(LOADING_SHOW_DELAY_MS));
        act(() => jest.advanceTimersByTime(100));
        rerender({ busy: false });
        act(() => jest.advanceTimersByTime(LOADING_MIN_VISIBLE_MS - 101));
        expect(result.current).toBe(true);
        act(() => jest.advanceTimersByTime(1));
        expect(result.current).toBe(false);
    });

    it('hides straight away when it has already been visible long enough', () => {
        const { result, rerender } = renderVisibility(true);
        act(() => jest.advanceTimersByTime(LOADING_SHOW_DELAY_MS + LOADING_MIN_VISIBLE_MS));
        rerender({ busy: false });
        act(() => jest.advanceTimersByTime(0));
        expect(result.current).toBe(false);
    });

    it('accepts custom timings', () => {
        const { result } = renderHook(() => useDelayedVisibility(true, { delayMs: 10, minVisibleMs: 0 }));
        act(() => jest.advanceTimersByTime(10));
        expect(result.current).toBe(true);
    });
});
