jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

import { act, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { AdminCodeScreen } from '@screens/Admin/AdminCodeScreen';
import { loadRecentSurveys } from '@services/recentSurveys';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasAcceptedTerms, recordTermsAccepted } from '@services/legal';
import { SurveyNotFoundError } from '@bapp/domain';
import { buildContext, buildSurvey } from '../../helpers/factories';
import { createMockService, deferred, renderWithService } from '../../helpers/testUtils';
import {
    mockNavigate,
    resetNavigationMock,
} from '../../helpers/reactNavigationMock';

beforeEach(async () => {
    resetNavigationMock();
    await AsyncStorage.clear();
    await recordTermsAccepted();
});

describe('AdminCodeScreen', () => {
    it('renders the code input', () => {
        renderWithService(<AdminCodeScreen />, createMockService());
        expect(screen.getByPlaceholderText('XXXXXX')).toBeOnTheScreen();
    });

    it('resumes the survey and navigates to the status screen', async () => {
        const service = createMockService({
            resumeSurvey: jest.fn().mockResolvedValue(
                buildContext({ survey: buildSurvey({ id: 'resumed-survey' }) }),
            ),
        });
        renderWithService(<AdminCodeScreen />, service);

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'ADMIN1');
        fireEvent.press(screen.getByText('Continue'));

        await waitFor(() => expect(service.resumeSurvey).toHaveBeenCalledWith('ADMIN1'));
        expect(mockNavigate).toHaveBeenCalledWith('SurveyStatusScreen', {
            surveyId: 'resumed-survey',
        });
        await waitFor(async () =>
            expect(await loadRecentSurveys()).toEqual([
                expect.objectContaining({ surveyId: 'resumed-survey', role: 'admin' }),
            ]),
        );
    });

    it('shows the survey is opening and ignores repeat taps until it has loaded', async () => {
        const resumed = deferred<ReturnType<typeof buildContext>>();
        const service = createMockService({ resumeSurvey: jest.fn().mockReturnValue(resumed.promise) });
        renderWithService(<AdminCodeScreen />, service);

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'ADMIN1');
        fireEvent.press(screen.getByText('Continue'));

        expect(await screen.findByRole('progressbar', { name: 'Opening survey…' })).toBeOnTheScreen();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeBusy();
        fireEvent.press(screen.getByText('Continue'));
        expect(service.resumeSurvey).toHaveBeenCalledTimes(1);

        await act(async () => resumed.resolve(buildContext({ survey: buildSurvey({ id: 'resumed-survey' }) })));
        expect(mockNavigate).toHaveBeenCalledWith('SurveyStatusScreen', { surveyId: 'resumed-survey' });
        await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).not.toBeBusy());
    });

    it('shows a not-found message and does not navigate when the code is not found', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        const service = createMockService({
            resumeSurvey: jest.fn().mockRejectedValue(new SurveyNotFoundError('not found')),
        });
        renderWithService(<AdminCodeScreen />, service);

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'zzz999');
        fireEvent.press(screen.getByText('Continue'));

        expect(await screen.findByText('Survey not found')).toBeOnTheScreen();
        expect(screen.getByText('No survey matches that admin code. Please check and try again.')).toBeOnTheScreen();
        expect(mockNavigate).not.toHaveBeenCalled();

        fireEvent.press(screen.getByText('OK'));
        await waitFor(() => expect(screen.queryByText('Survey not found')).not.toBeOnTheScreen());
        errorSpy.mockRestore();
    });

    it('shows a connection message when the survey could not be loaded', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        const service = createMockService({
            resumeSurvey: jest.fn().mockRejectedValue(new Error('unavailable')),
        });
        renderWithService(<AdminCodeScreen />, service);

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'abc123');
        fireEvent.press(screen.getByText('Continue'));

        expect(await screen.findByText("Couldn't load the survey")).toBeOnTheScreen();
        expect(screen.getByText('Check your connection and try again.')).toBeOnTheScreen();
        expect(screen.queryByText('Survey not found')).toBeNull();
        expect(mockNavigate).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it('disables continue until a valid code is entered', () => {
        const service = createMockService();
        renderWithService(<AdminCodeScreen />, service);
        expect(screen.getByLabelText('Continue')).toBeDisabled();

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'abc');
        expect(screen.getByLabelText('Continue')).toBeDisabled();
        expect(screen.queryByText('Codes are 6 letters or numbers')).toBeNull();

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'ab-12c');
        expect(screen.getByText('Codes are 6 letters or numbers')).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Continue'));
        expect(service.resumeSurvey).not.toHaveBeenCalled();

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'abc123');
        expect(screen.getByLabelText('Continue')).toBeEnabled();
    });
});

describe('AdminCodeScreen terms', () => {
    beforeEach(() => AsyncStorage.clear());

    it('asks for the terms before resuming the first time', async () => {
        const service = createMockService({
            resumeSurvey: jest.fn().mockResolvedValue(buildContext({ survey: buildSurvey({ id: 's1' }) })),
        });
        renderWithService(<AdminCodeScreen />, service);

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'ADMIN1');
        fireEvent.press(screen.getByText('Continue'));

        expect(await screen.findByText('Agree to the terms to open this survey')).toBeOnTheScreen();
        expect(service.resumeSurvey).not.toHaveBeenCalled();

        fireEvent.press(screen.getByTestId('terms-checkbox'));
        fireEvent.press(screen.getByText('Continue'));

        await waitFor(() => expect(service.resumeSurvey).toHaveBeenCalledWith('ADMIN1'));
        await waitFor(async () => expect(await hasAcceptedTerms()).toBe(true));
    });

    it('does not record acceptance when the code fails', async () => {
        const service = createMockService({
            resumeSurvey: jest.fn().mockRejectedValue(new SurveyNotFoundError('ADMIN1')),
        });
        renderWithService(<AdminCodeScreen />, service);

        fireEvent.press(await screen.findByTestId('terms-checkbox'));
        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'ADMIN1');
        fireEvent.press(screen.getByText('Continue'));

        expect(await screen.findByText('Survey not found')).toBeOnTheScreen();
        expect(await hasAcceptedTerms()).toBe(false);
    });
});
