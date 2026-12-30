import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatDeletionDate, hasAcceptedTerms, recordTermsAccepted } from '@services/legal';

beforeEach(() => AsyncStorage.clear());

describe('terms acceptance', () => {
    it('is asked once per terms version', async () => {
        expect(await hasAcceptedTerms('draft-1')).toBe(false);
        await recordTermsAccepted('draft-1');
        expect(await hasAcceptedTerms('draft-1')).toBe(true);
        expect(await hasAcceptedTerms('draft-2')).toBe(false);
    });
});

describe('formatDeletionDate', () => {
    it('shows day, short month and year', () => {
        expect(formatDeletionDate(new Date(2027, 1, 14))).toBe('14 Feb 2027');
    });
});
