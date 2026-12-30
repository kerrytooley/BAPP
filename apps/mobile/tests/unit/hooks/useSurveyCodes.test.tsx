import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type { SurveyService } from '@bapp/domain';
import { SurveyServiceProvider } from '@services/surveyServiceContext';
import { useSurveyCodes } from '../../../src/hooks/useSurveyCodes';

const wrapperFor = (service: Partial<SurveyService>) =>
    ({ children }: { children: ReactNode }) => (
        <SurveyServiceProvider value={service as SurveyService}>{children}</SurveyServiceProvider>
    );

describe('useSurveyCodes', () => {
    it("loads the survey's codes", async () => {
        const getCodes = jest.fn().mockResolvedValue({ adminCode: 'adm111', surveyorCode: 'sur222' });
        const { result } = renderHook(() => useSurveyCodes('survey-1'), { wrapper: wrapperFor({ getCodes }) });
        expect(result.current.codes).toBeNull();
        await waitFor(() => expect(result.current.codes).toEqual({ adminCode: 'adm111', surveyorCode: 'sur222' }));
        expect(getCodes).toHaveBeenCalledWith('survey-1');
        expect(result.current.failed).toBe(false);
    });

    it('reports a failure (e.g. not an admin) without throwing', async () => {
        const getCodes = jest.fn().mockRejectedValue(new Error('Only an admin can see the codes'));
        const { result } = renderHook(() => useSurveyCodes('survey-1'), { wrapper: wrapperFor({ getCodes }) });
        await waitFor(() => expect(result.current.failed).toBe(true));
        expect(result.current.codes).toBeNull();
    });

    it('reloads when the survey changes, e.g. after new codes are issued', async () => {
        const getCodes = jest.fn()
            .mockResolvedValueOnce({ adminCode: 'adm111', surveyorCode: 'sur222' })
            .mockResolvedValueOnce({ adminCode: 'adm333', surveyorCode: 'sur444' });
        const { result, rerender } = renderHook(({ version }: { version: number }) => useSurveyCodes('survey-1', version), {
            wrapper: wrapperFor({ getCodes }),
            initialProps: { version: 1 },
        });
        await waitFor(() => expect(result.current.codes?.adminCode).toBe('adm111'));
        rerender({ version: 2 });
        await waitFor(() => expect(result.current.codes?.adminCode).toBe('adm333'));
    });

    it('does nothing without a survey', () => {
        const getCodes = jest.fn();
        const { result } = renderHook(() => useSurveyCodes(undefined), { wrapper: wrapperFor({ getCodes }) });
        expect(result.current.codes).toBeNull();
        expect(getCodes).not.toHaveBeenCalled();
    });
});
