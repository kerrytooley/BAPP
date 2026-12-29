import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SurveyService } from '@bapp/domain';
import { RECENT_SURVEYS_KEY, loadRecentSurveys, type RecentSurvey } from '@services/recentSurveys';
import { adoptRecentSurveys } from '@services/membershipMigration';

// Entries as 1.0 wrote them: no `adopted` flag.
const entry = (surveyId: string, role: 'admin' | 'surveyor', extra: Partial<RecentSurvey> = {}): RecentSurvey => ({
    surveyId,
    role,
    name: surveyId,
    postcode: null,
    surveyCreatedAt: new Date().toISOString(),
    lastOpenedAt: new Date().toISOString(),
    ...extra,
});

const seed = (list: RecentSurvey[]) => AsyncStorage.setItem(RECENT_SURVEYS_KEY, JSON.stringify(list));

beforeEach(async () => {
    await AsyncStorage.clear();
});

describe('adoptRecentSurveys', () => {
    it('joins each survey this device used under 1.0, and remembers which it has', async () => {
        await seed([entry('s1', 'admin'), entry('s2', 'surveyor', { surveyorId: 'sv-1' })]);
        const adoptSurvey = jest.fn().mockResolvedValue(true);
        await expect(adoptRecentSurveys({ adoptSurvey } as unknown as SurveyService)).resolves.toEqual({ adopted: 2, pending: 0 });
        expect(adoptSurvey).toHaveBeenCalledWith('s1', 'admin');
        expect(adoptSurvey).toHaveBeenCalledWith('s2', 'surveyor');
        const stored = await loadRecentSurveys();
        expect(stored.every((e) => e.adopted)).toBe(true);
        expect(stored.find((e) => e.surveyId === 's2')?.surveyorId).toBe('sv-1');

        adoptSurvey.mockClear();
        await adoptRecentSurveys({ adoptSurvey } as unknown as SurveyService);
        expect(adoptSurvey).not.toHaveBeenCalled();
    });

    it('leaves surveys it could not adopt (offline, not signed in) for next time', async () => {
        await seed([entry('s1', 'admin'), entry('s2', 'surveyor')]);
        const adoptSurvey = jest.fn().mockImplementation(async (id: string) => id === 's1');
        await expect(adoptRecentSurveys({ adoptSurvey } as unknown as SurveyService)).resolves.toEqual({ adopted: 1, pending: 1 });
        const stored = await loadRecentSurveys();
        expect(stored.find((e) => e.surveyId === 's2')?.adopted).toBeFalsy();
    });

    it('skips entries already adopted or recorded by 1.1', async () => {
        await seed([entry('s1', 'admin', { adopted: true })]);
        const adoptSurvey = jest.fn();
        await adoptRecentSurveys({ adoptSurvey } as unknown as SurveyService);
        expect(adoptSurvey).not.toHaveBeenCalled();
    });
});
