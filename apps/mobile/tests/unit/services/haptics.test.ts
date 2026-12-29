import * as Haptics from 'expo-haptics';
import { haptics } from '@services/haptics';

jest.mock('expo-haptics', () => ({
    impactAsync: jest.fn(() => Promise.resolve()),
    notificationAsync: jest.fn(() => Promise.resolve()),
    ImpactFeedbackStyle: { Light: 'light' },
    NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));

const impactAsync = Haptics.impactAsync as jest.Mock;
const notificationAsync = Haptics.notificationAsync as jest.Mock;

describe('haptics', () => {
    beforeEach(() => jest.clearAllMocks());

    it('gives a light impact for a tap', () => {
        haptics.tap();
        expect(impactAsync).toHaveBeenCalledWith('light');
    });

    it('uses notification feedback for success and error', () => {
        haptics.success();
        haptics.error();
        expect(notificationAsync).toHaveBeenNthCalledWith(1, 'success');
        expect(notificationAsync).toHaveBeenNthCalledWith(2, 'error');
    });

    it('ignores a haptics call that rejects', async () => {
        impactAsync.mockReturnValueOnce(Promise.reject(new Error('no motor')));
        expect(() => haptics.tap()).not.toThrow();
        await Promise.resolve();
    });

    it('ignores a missing native module', () => {
        notificationAsync.mockImplementationOnce(() => {
            throw new Error('Cannot find native module');
        });
        expect(() => haptics.error()).not.toThrow();
    });
});
