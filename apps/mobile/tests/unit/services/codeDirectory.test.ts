const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => { mockStore.set(key, value); }),
    deleteItemAsync: jest.fn(async (key: string) => { mockStore.delete(key); }),
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
}));

import * as SecureStore from 'expo-secure-store';
import { SecureCodeDirectory, CODE_DIRECTORY_KEY, MAX_REMEMBERED_CODES } from '@services/codeDirectory';

beforeEach(() => {
    mockStore.clear();
    jest.clearAllMocks();
});

describe('SecureCodeDirectory', () => {
    it('remembers codes across instances (app restarts), in secure storage', async () => {
        await new SecureCodeDirectory().put('abc123', { surveyId: 's1', role: 'admin' });
        await expect(new SecureCodeDirectory().get('abc123')).resolves.toEqual({ surveyId: 's1', role: 'admin' });
        expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
            CODE_DIRECTORY_KEY,
            expect.any(String),
            { keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY' },
        );
        expect(await new SecureCodeDirectory().get('zzz999')).toBeNull();
    });

    it("forgets a survey's codes", async () => {
        const directory = new SecureCodeDirectory();
        await directory.put('abc123', { surveyId: 's1', role: 'admin' });
        await directory.put('def456', { surveyId: 's1', role: 'surveyor' });
        await directory.put('ghi789', { surveyId: 's2', role: 'surveyor' });
        await directory.forgetSurvey('s1');
        const reopened = new SecureCodeDirectory();
        expect(await reopened.get('abc123')).toBeNull();
        expect(await reopened.get('def456')).toBeNull();
        expect(await reopened.get('ghi789')).toEqual({ surveyId: 's2', role: 'surveyor' });
    });

    it('keeps only the most recent codes', async () => {
        const directory = new SecureCodeDirectory();
        for (let i = 0; i < MAX_REMEMBERED_CODES + 5; i++) {
            await directory.put(`c${String(i).padStart(5, '0')}`, { surveyId: `s${i}`, role: 'surveyor' });
        }
        expect(await directory.get('c00000')).toBeNull();
        expect(await directory.get(`c${String(MAX_REMEMBERED_CODES + 4).padStart(5, '0')}`)).not.toBeNull();
    });

    it('treats unreadable or corrupt storage as empty rather than failing', async () => {
        mockStore.set(CODE_DIRECTORY_KEY, '{not json');
        await expect(new SecureCodeDirectory().get('abc123')).resolves.toBeNull();
        (SecureStore.getItemAsync as jest.Mock).mockRejectedValueOnce(new Error('keychain locked'));
        await expect(new SecureCodeDirectory().get('abc123')).resolves.toBeNull();
    });
});
