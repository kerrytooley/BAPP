import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { RecentSurvey } from '@services/recentSurveys';
import { useRecentSurveys } from '../../../src/hooks/useRecentSurveys';

jest.mock('@react-navigation/native', () => require('../../helpers/reactNavigationMock'));

const pending: ((list: RecentSurvey[]) => void)[] = [];
jest.mock('@services/recentSurveys', () => ({
    loadRecentSurveys: jest.fn(() => new Promise((resolve) => pending.push(resolve))),
}));

const entry = (surveyId: string) => ({ surveyId, role: 'admin' }) as RecentSurvey;

describe('useRecentSurveys', () => {
    beforeEach(() => { pending.length = 0; });

    // A reload started before a removal can finish after it; showing its stale
    // list would bring the removed survey back.
    it('keeps the newest load when loads finish out of order', async () => {
        const { result } = renderHook(() => useRecentSurveys());
        await waitFor(() => expect(pending).toHaveLength(1));

        let latest!: Promise<void>;
        act(() => { latest = result.current.refresh(); });
        expect(pending).toHaveLength(2);

        await act(async () => { pending[1]([]); await latest; });
        await act(async () => { pending[0]([entry('removed')]); });

        expect(result.current.surveys).toEqual([]);
    });

    it('shows what the load returns', async () => {
        const { result } = renderHook(() => useRecentSurveys());
        await waitFor(() => expect(pending).toHaveLength(1));
        await act(async () => { pending[0]([entry('s1')]); });
        expect(result.current.surveys).toEqual([entry('s1')]);
    });
});
