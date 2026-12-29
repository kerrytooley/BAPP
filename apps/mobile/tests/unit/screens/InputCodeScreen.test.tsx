jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

import { screen, fireEvent, waitFor } from '@testing-library/react-native';
import { SurveyNotFoundError } from '@bapp/domain';
import { InputCodeScreen } from '@screens/Surveyor/InputCodeScreen';
import { loadRecentSurveys } from '@services/recentSurveys';
import { buildContext, buildSurvey } from '../../helpers/factories';
import { createMockService, renderWithService } from '../../helpers/testUtils';
import {
    mockNavigate,
    resetNavigationMock,
} from '../../helpers/reactNavigationMock';

beforeEach(resetNavigationMock);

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

describe('InputCodeScreen notice', () => {
    it('tells surveyors who sees their data and that it is deleted automatically', () => {
        renderWithService(<InputCodeScreen />, createMockService());
        expect(screen.getByText(/Your name and observations are shared with this survey's admin and surveyors/)).toBeOnTheScreen();
        expect(screen.getByText(/deleted automatically/)).toBeOnTheScreen();
        expect(screen.getByText('Privacy notice')).toBeOnTheScreen();
    });
});
