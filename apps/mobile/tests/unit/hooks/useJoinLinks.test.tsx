import { act, renderHook } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { useJoinLinks } from '../../../src/hooks/useJoinLinks';

type UrlListener = (event: { url: string }) => void;

function mockLinking(initialUrl: string | null) {
    let listener: UrlListener = () => { };
    const remove = jest.fn();
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(initialUrl);
    jest.spyOn(Linking, 'addEventListener').mockImplementation(((_type: string, fn: UrlListener) => {
        listener = fn;
        return { remove };
    }) as never);
    return { open: (url: string) => act(() => listener({ url })), remove };
}

afterEach(() => jest.restoreAllMocks());

describe('useJoinLinks', () => {
    it('joins from the link that launched the app', async () => {
        mockLinking('https://join.bapp-app.com/j#k3x9pq');
        const onCode = jest.fn();
        renderHook(() => useJoinLinks(onCode));
        await act(async () => { });
        expect(onCode).toHaveBeenCalledWith('k3x9pq');
    });

    it('joins from links opened while the app is running, ignoring other links', async () => {
        const linking = mockLinking(null);
        const onCode = jest.fn();
        renderHook(() => useJoinLinks(onCode));
        await act(async () => { });
        linking.open('https://example.com/whatever');
        linking.open('bapp://j#abc123');
        expect(onCode).toHaveBeenCalledTimes(1);
        expect(onCode).toHaveBeenCalledWith('abc123');
    });

    it('stops listening when unmounted', async () => {
        const linking = mockLinking(null);
        const { unmount } = renderHook(() => useJoinLinks(jest.fn()));
        unmount();
        expect(linking.remove).toHaveBeenCalled();
    });
});
