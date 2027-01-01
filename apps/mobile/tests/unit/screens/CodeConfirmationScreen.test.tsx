jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

import { screen, fireEvent, waitFor } from '@testing-library/react-native';
import { CodeConfirmationScreen } from '@screens/Surveyor/CodeConfirmationScreen';
import { buildContext, buildSurvey, buildSurveyor } from '../../helpers/factories';
import {
    createMockService,
    mockSubscribeContext,
    renderWithActiveSurvey,
} from '../../helpers/testUtils';
import {
    mockGoBack,
    mockNavigate,
    resetNavigationMock,
    setRouteParams,
} from '../../helpers/reactNavigationMock';
import { formatDate } from '@utils/dateTimeUtils';
import type { SurveyContext } from '@bapp/domain';

beforeEach(() => {
    resetNavigationMock();
    setRouteParams({ surveyId: 'survey-1' });
});

describe('CodeConfirmationScreen', () => {
    it('shows the survey name, postcode and date once loaded', async () => {
        const date = new Date(2026, 6, 13);
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({
                    survey: buildSurvey({ name: 'Dusk count', postcode: 'SW1A 1AA', date }),
                }),
            ),
        });
        renderWithActiveSurvey(<CodeConfirmationScreen />, service);
        await waitFor(() =>
            expect(screen.getByText('Dusk count - SW1A 1AA')).toBeOnTheScreen(),
        );
        expect(screen.getByText(formatDate(date))).toBeOnTheScreen();
    });

    it('shows placeholders, not "not found", and holds Continue until the survey has loaded', () => {
        const service = createMockService({
            subscribeSurveyContext: jest.fn((_id: string, _cb: (ctx: SurveyContext) => void) => jest.fn()),
        });
        renderWithActiveSurvey(<CodeConfirmationScreen />, service);
        expect(screen.getByRole('progressbar', { name: 'Loading survey' })).toBeOnTheScreen();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
        expect(screen.queryByText('Survey name not found')).toBeNull();
        expect(screen.queryByText('Survey date not found')).toBeNull();
    });

    it('shows the name alone, with no date line, when the optional postcode and date are missing', async () => {
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({
                    survey: buildSurvey({ name: 'A name without a postcode', postcode: null, date: null }),
                }),
            ),
        });
        renderWithActiveSurvey(<CodeConfirmationScreen />, service);
        await waitFor(() =>
            expect(screen.getByText('A name without a postcode')).toBeOnTheScreen(),
        );
        expect(screen.queryByText('Survey name not found')).toBeNull();
        expect(screen.queryByText('Survey date not found')).toBeNull();
        expect(screen.queryByTestId('confirmation-survey-date')).toBeNull();
    });

    it('shows the name and postcode without a date line when only the date is missing', async () => {
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({
                    survey: buildSurvey({ name: 'With a postcode', postcode: 'SH1A 1AQ', date: null }),
                }),
            ),
        });
        renderWithActiveSurvey(<CodeConfirmationScreen />, service);
        await waitFor(() =>
            expect(screen.getByText('With a postcode - SH1A 1AQ')).toBeOnTheScreen(),
        );
        expect(screen.queryByTestId('confirmation-survey-date')).toBeNull();
    });

    it.each([
        ['a site pin', { postcode: null, sitePin: { latitude: 51.5, longitude: -0.1 } }, true],
        ['a postcode', { postcode: 'SW1A 1AA', sitePin: null }, true],
        ['neither', { postcode: null, sitePin: null }, false],
    ])('offers directions to a survey with %s', async (_case, where, offered) => {
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ survey: buildSurvey({ name: 'Dusk count', ...where }) })),
        });
        renderWithActiveSurvey(<CodeConfirmationScreen />, service);
        await waitFor(() => expect(screen.getByText(/^Dusk count/)).toBeOnTheScreen());
        expect(screen.queryAllByRole('button', { name: 'Directions' })).toHaveLength(offered ? 1 : 0);
    });

    it('falls back when the survey has no name', async () => {
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({
                    survey: buildSurvey({ name: '', postcode: 'SW1A 1AA', date: null }),
                }),
            ),
        });
        renderWithActiveSurvey(<CodeConfirmationScreen />, service);
        await waitFor(() =>
            expect(screen.getByText('Survey name not found')).toBeOnTheScreen(),
        );
    });

    it('goes back when the details do not look right', async () => {
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(buildContext()),
        });
        renderWithActiveSurvey(<CodeConfirmationScreen />, service);
        fireEvent.press(screen.getByText('Continue'));
        fireEvent.press(screen.getByText("Doesn't look right?"));
        expect(mockGoBack).toHaveBeenCalledTimes(1);
    });

    it('continues to surveyor selection for a new join', () => {
        renderWithActiveSurvey(<CodeConfirmationScreen />, createMockService());
        fireEvent.press(screen.getByText('Continue'));
        expect(mockNavigate).toHaveBeenCalledWith('SelectSurveyorScreen', { surveyId: 'survey-1' });
    });

    describe('when returning from the recent surveys menu', () => {
        const service = () => createMockService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({ surveyors: [buildSurveyor({ id: 's-1', name: 'Ada' })] }),
            ),
        });

        it('asks the surveyor to confirm the survey', () => {
            setRouteParams({ surveyId: 'survey-1', returning: true, surveyorId: 's-1' });
            renderWithActiveSurvey(<CodeConfirmationScreen />, service());
            expect(screen.getByText('Is this your survey?')).toBeOnTheScreen();
        });

        it('welcomes back the remembered surveyor', () => {
            setRouteParams({ surveyId: 'survey-1', returning: true, surveyorId: 's-1' });
            renderWithActiveSurvey(<CodeConfirmationScreen />, service());
            fireEvent.press(screen.getByText('Continue'));
            expect(mockNavigate).toHaveBeenCalledWith('WelcomeBackScreen', { surveyId: 'survey-1', surveyorId: 's-1' });
        });

        it('asks who they are when the remembered surveyor is gone', () => {
            setRouteParams({ surveyId: 'survey-1', returning: true, surveyorId: 'removed' });
            renderWithActiveSurvey(<CodeConfirmationScreen />, service());
            fireEvent.press(screen.getByText('Continue'));
            expect(mockNavigate).toHaveBeenCalledWith('SelectSurveyorScreen', { surveyId: 'survey-1' });
        });

        it('returns to the welcome screen when it is the wrong survey', () => {
            setRouteParams({ surveyId: 'survey-1', returning: true, surveyorId: 's-1' });
            renderWithActiveSurvey(<CodeConfirmationScreen />, service());
            fireEvent.press(screen.getByText("Doesn't look right?"));
            expect(mockNavigate).toHaveBeenCalledWith('Welcome');
            expect(mockGoBack).not.toHaveBeenCalled();
        });
    });
});
