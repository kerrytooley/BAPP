jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);
jest.mock('@services/crashReporting', () => ({
    ...jest.requireActual('@services/crashReporting'),
    logEvent: jest.fn(),
    reportError: jest.fn(),
}));

import { screen, fireEvent, waitFor } from '@testing-library/react-native';
import { SurveyNotFoundError } from '@bapp/domain';
import { InputCodeScreen, JOIN_FAILED_MESSAGE } from '@screens/Surveyor/InputCodeScreen';
import { loadRecentSurveys } from '@services/recentSurveys';
import { logEvent, reportError } from '@services/crashReporting';
import { buildContext, buildSurvey } from '../../helpers/factories';
import { createMockService, renderWithService } from '../../helpers/testUtils';
import {
    mockNavigate,
    resetNavigationMock,
    setRouteParams,
} from '../../helpers/reactNavigationMock';

beforeEach(() => {
    resetNavigationMock();
    jest.mocked(logEvent).mockClear();
    jest.mocked(reportError).mockClear();
});

describe('InputCodeScreen', () => {
    it('renders the code input', () => {
        renderWithService(<InputCodeScreen />, createMockService());
        expect(screen.getByPlaceholderText('XXXXXX')).toBeOnTheScreen();
    });

    it('joins the survey and confirms the code', async () => {
        const service = createMockService({
            joinSurvey: jest.fn().mockResolvedValue(
                buildContext({ survey: buildSurvey({ id: 'joined-survey' }) }),
            ),
        });
        renderWithService(<InputCodeScreen />, service);
        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'BAT123');
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(service.joinSurvey).toHaveBeenCalledWith('BAT123'));
        expect(mockNavigate).toHaveBeenCalledWith('CodeConfirmationScreen', {
            surveyId: 'joined-survey',
        });
        await waitFor(async () =>
            expect(await loadRecentSurveys()).toEqual([
                expect.objectContaining({ surveyId: 'joined-survey', role: 'surveyor' }),
            ]),
        );
    });

    it('does not navigate when joining fails', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        const service = createMockService({
            joinSurvey: jest.fn().mockRejectedValue(new SurveyNotFoundError('bad code')),
        });
        renderWithService(<InputCodeScreen />, service);
        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'zzz999');
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(errorSpy).toHaveBeenCalled());
        expect(mockNavigate).not.toHaveBeenCalled();
        expect(
            await screen.findByText("Oops! Looks like there's no survey matching that code"),
        ).toBeOnTheScreen();

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'zzz998');
        expect(screen.queryByText("Oops! Looks like there's no survey matching that code")).toBeNull();
    });

    it('asks to retry, not to change the code, when the survey cannot be loaded', async () => {
        jest.spyOn(console, 'error').mockImplementation(() => { });
        const service = createMockService({
            joinSurvey: jest.fn().mockRejectedValue(new Error('unavailable')),
        });
        renderWithService(<InputCodeScreen />, service);
        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'BAT123');
        fireEvent.press(screen.getByText('Continue'));
        expect(
            await screen.findByText("Couldn't load the survey. Check your connection and try again"),
        ).toBeOnTheScreen();
        expect(screen.queryByText("Oops! Looks like there's no survey matching that code")).toBeNull();
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('disables continue until a valid code is entered', () => {
        const service = createMockService();
        renderWithService(<InputCodeScreen />, service);
        expect(screen.getByLabelText('Continue')).toBeDisabled();

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'bat!');
        expect(screen.getByText('Codes are 6 letters or numbers')).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Continue'));
        expect(service.joinSurvey).not.toHaveBeenCalled();

        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'BAT123');
        expect(screen.getByLabelText('Continue')).toBeEnabled();
        expect(screen.queryByText('Codes are 6 letters or numbers')).toBeNull();
    });
});

describe('InputCodeScreen for a surveyor', () => {
    it("doesn't ask surveyors about data handling: the admin has already agreed to it", () => {
        renderWithService(<InputCodeScreen />, createMockService());
        expect(screen.queryByText(/shared with this survey's admin/)).toBeNull();
        expect(screen.queryByTestId('terms-checkbox')).toBeNull();
    });
});

describe('InputCodeScreen opened from a survey link', () => {
    afterEach(() => setRouteParams({}));

    it('fills in the code and joins straight away', async () => {
        setRouteParams({ linkCode: 'k3x9pq', linkAt: 1 });
        const service = createMockService({
            joinSurvey: jest.fn().mockResolvedValue(buildContext({ survey: buildSurvey({ id: 'linked' }) })),
        });
        renderWithService(<InputCodeScreen />, service);

        expect(screen.getByDisplayValue('k3x9pq')).toBeOnTheScreen();
        await waitFor(() => expect(service.joinSurvey).toHaveBeenCalledWith('k3x9pq'));
        expect(service.joinSurvey).toHaveBeenCalledTimes(1);
        expect(mockNavigate).toHaveBeenCalledWith('CodeConfirmationScreen', { surveyId: 'linked' });
    });

    it("shows the usual message when there's no signal, keeping the code to try again", async () => {
        setRouteParams({ linkCode: 'k3x9pq', linkAt: 2 });
        const service = createMockService({
            joinSurvey: jest.fn()
                .mockRejectedValueOnce(Object.assign(new Error('offline'), { code: 'firestore/unavailable' }))
                .mockResolvedValue(buildContext({ survey: buildSurvey({ id: 'linked' }) })),
        });
        renderWithService(<InputCodeScreen />, service);

        expect(await screen.findByText(JOIN_FAILED_MESSAGE)).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('CodeConfirmationScreen', { surveyId: 'linked' }));
    });
});

describe('InputCodeScreen logging', () => {
    // Codes are credentials: they must never reach logs or Crashlytics.
    const logged = () => JSON.stringify([
        jest.mocked(logEvent).mock.calls,
        jest.mocked(reportError).mock.calls.map(([, message]) => message),
    ]);

    it('keeps the code out of the logs when joining', async () => {
        const service = createMockService({
            joinSurvey: jest.fn().mockResolvedValue(buildContext({ survey: buildSurvey({ id: 'joined-survey' }) })),
        });
        renderWithService(<InputCodeScreen />, service);
        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'BAT123');
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
        expect(logEvent).toHaveBeenCalledWith('Joined survey joined-survey using a surveyor code');
        expect(logged()).not.toContain('BAT123');
    });

    it('keeps the code out of the error report when joining fails', async () => {
        const service = createMockService({
            joinSurvey: jest.fn().mockRejectedValue(new SurveyNotFoundError('no survey')),
        });
        renderWithService(<InputCodeScreen />, service);
        fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), 'zzz999');
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(reportError).toHaveBeenCalled());
        expect(logged()).not.toContain('zzz999');
    });
});
