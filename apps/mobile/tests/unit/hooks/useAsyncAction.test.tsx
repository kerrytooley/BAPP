import type { ReactNode } from 'react';
import { act, renderHook, screen, waitFor } from '@testing-library/react-native';
import { haptics } from '@services/haptics';
import * as crashReporting from '@services/crashReporting';
import { LoadingOverlayProvider } from '@services/LoadingOverlayProvider';
import { useAsyncAction } from '../../../src/hooks/useAsyncAction';

jest.mock('@services/haptics', () => ({
    haptics: { tap: jest.fn(), success: jest.fn(), error: jest.fn() },
}));

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => { resolve = r; });
    return { promise, resolve };
}

const withOverlay = ({ children }: { children: ReactNode }) => (
    <LoadingOverlayProvider>{children}</LoadingOverlayProvider>
);

describe('useAsyncAction', () => {
    beforeEach(() => jest.clearAllMocks());

    it('is pending while the action runs and settles afterwards', async () => {
        const work = deferred();
        const { result } = renderHook(() => useAsyncAction(() => work.promise));
        expect(result.current.pending).toBe(false);

        let running!: Promise<void>;
        act(() => { running = result.current.run(); });
        expect(result.current.pending).toBe(true);

        await act(async () => {
            work.resolve();
            await running;
        });
        expect(result.current.pending).toBe(false);
    });

    it('ignores repeat runs until the first one settles', async () => {
        const work = deferred();
        const action = jest.fn(() => work.promise);
        const { result } = renderHook(() => useAsyncAction(action));

        let first!: Promise<void>;
        act(() => { first = result.current.run(); });
        await act(() => result.current.run());
        expect(action).toHaveBeenCalledTimes(1);

        await act(async () => {
            work.resolve();
            await first;
        });
        await act(() => result.current.run());
        expect(action).toHaveBeenCalledTimes(2);
    });

    it('passes arguments through and uses the latest action', async () => {
        const first = jest.fn();
        const second = jest.fn();
        const { result, rerender } = renderHook(
            ({ action }: { action: (value: string) => void }) => useAsyncAction(action),
            { initialProps: { action: first } },
        );
        rerender({ action: second });
        await act(() => result.current.run('bat'));
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledWith('bat');
    });

    it('gives a light haptic tap on start unless turned off', async () => {
        const { result } = renderHook(() => useAsyncAction(jest.fn()));
        await act(() => result.current.run());
        expect(haptics.tap).toHaveBeenCalledTimes(1);

        const quiet = renderHook(() => useAsyncAction(jest.fn(), { haptic: false }));
        await act(() => quiet.result.current.run());
        expect(haptics.tap).toHaveBeenCalledTimes(1);
    });

    it('reports an unexpected failure instead of leaving it unhandled, and recovers', async () => {
        const report = jest.spyOn(crashReporting, 'reportError').mockImplementation(() => undefined);
        const failure = new Error('boom');
        const { result } = renderHook(() =>
            useAsyncAction(() => Promise.reject(failure), { loadingMessage: 'Saving…' }),
        );
        await act(() => result.current.run());
        expect(report).toHaveBeenCalledWith(failure, 'Failed while "Saving…"');
        expect(haptics.error).toHaveBeenCalled();
        expect(result.current.pending).toBe(false);
    });

    it('labels failures without a loading message generically', async () => {
        const report = jest.spyOn(crashReporting, 'reportError').mockImplementation(() => undefined);
        const { result } = renderHook(() => useAsyncAction(() => { throw new Error('sync'); }));
        await act(() => result.current.run());
        expect(report).toHaveBeenCalledWith(expect.any(Error), 'Async action failed');
    });

    it('shows the full-screen loader with its message while slow work runs', async () => {
        const work = deferred();
        const { result } = renderHook(
            () => useAsyncAction(() => work.promise, { loadingMessage: 'Joining survey…' }),
            { wrapper: withOverlay },
        );
        let running!: Promise<void>;
        act(() => { running = result.current.run(); });

        expect(await screen.findByText('Joining survey…')).toBeOnTheScreen();
        await act(async () => {
            work.resolve();
            await running;
        });
        await waitFor(() => expect(screen.queryByTestId('loading-overlay')).not.toBeOnTheScreen());
    });

    it('does not update state after unmounting mid-action', async () => {
        const work = deferred();
        const { result, unmount } = renderHook(() => useAsyncAction(() => work.promise));
        let running!: Promise<void>;
        act(() => { running = result.current.run(); });
        unmount();
        await act(async () => {
            work.resolve();
            await running;
        });
        expect(result.current.pending).toBe(true);
    });
});
