jest.mock('expo-constants', () => ({ expoConfig: { version: '1.1.0' } }));

import { act, renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { setAppSettings, type AppSettings } from '@services/appSettings';
import { useUpdateRequired } from '../../../src/hooks/useUpdateRequired';

function fakeSettings(values: Record<string, string>) {
    const listeners = new Set<() => void>();
    const settings: AppSettings & { set(v: Record<string, string>): void } = {
        text: (key) => values[key] ?? null,
        onChange: (l) => { listeners.add(l); return () => listeners.delete(l); },
        set: (v) => { Object.assign(values, v); listeners.forEach((l) => l()); },
    };
    return settings;
}

afterEach(() => setAppSettings(null));

describe('useUpdateRequired', () => {
    it('is not required without settings (in-memory backend) or a minimum', () => {
        expect(renderHook(() => useUpdateRequired()).result.current.required).toBe(false);
        setAppSettings(fakeSettings({}));
        expect(renderHook(() => useUpdateRequired()).result.current.required).toBe(false);
    });

    it("is required when this platform's minimum is newer than this build", () => {
        const key = Platform.OS === 'ios' ? 'minVersionIos' : 'minVersionAndroid';
        const store = Platform.OS === 'ios' ? 'storeUrlIos' : 'storeUrlAndroid';
        setAppSettings(fakeSettings({ [key]: '1.2.0', [store]: 'https://example.test/bapp' }));
        const { result } = renderHook(() => useUpdateRequired());
        expect(result.current).toEqual({ required: true, storeUrl: 'https://example.test/bapp' });
    });

    it('updates when the settings arrive later', () => {
        const key = Platform.OS === 'ios' ? 'minVersionIos' : 'minVersionAndroid';
        const settings = fakeSettings({});
        setAppSettings(settings);
        const { result } = renderHook(() => useUpdateRequired());
        expect(result.current.required).toBe(false);
        act(() => settings.set({ [key]: '9.0.0' }));
        expect(result.current.required).toBe(true);
        act(() => settings.set({ [key]: '1.1.0' }));
        expect(result.current.required).toBe(false);
    });
});
