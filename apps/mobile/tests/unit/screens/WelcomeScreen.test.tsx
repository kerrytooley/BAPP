jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

import { screen, fireEvent, waitFor, within } from '@testing-library/react-native';
import { Animated, Linking, StyleSheet } from 'react-native';
import { PRIVACY_URL, TERMS_URL } from '@services/legal';
import { WelcomeScreen } from '@screens/WelcomeScreen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadRecentSurveys, recordRecentSurvey, RECENT_SURVEYS_KEY } from '@services/recentSurveys';
import { buildContext, buildLocation, buildSurvey, buildSurveyor } from '../../helpers/factories';
import { createMockService, renderWithService } from '../../helpers/testUtils';
import { mockNavigate, resetNavigationMock } from '../../helpers/reactNavigationMock';

const survey = buildSurvey({ id: 'survey-1', name: 'Dusk count', postcode: 'SW1A 1AA', createdAt: new Date() });

beforeEach(() => {
    resetNavigationMock();
    // Finish the panel slide instantly; real-time animations make these tests slow and flaky under load.
    jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
        start: (callback?: (result: { finished: boolean }) => void) => {
            (value as Animated.Value).setValue(config.toValue as number);
            callback?.({ finished: true });
        },
        stop: () => { },
        reset: () => { },
    }));
});

afterEach(() => jest.restoreAllMocks());

const openMenu = async () => {
    fireEvent.press(screen.getByLabelText('Recent surveys'));
    await screen.findByText('Your recent surveys');
};

describe('WelcomeScreen', () => {
    it('renders both entry options', () => {
        renderWithService(<WelcomeScreen />, createMockService());
        expect(screen.getByText('Join as Survey Admin')).toBeOnTheScreen();
        expect(screen.getByText('Join as Surveyor')).toBeOnTheScreen();
    });

    it('navigates to the Admin flow', () => {
        renderWithService(<WelcomeScreen />, createMockService());
        fireEvent.press(screen.getByText('Join as Survey Admin'));
        expect(mockNavigate).toHaveBeenCalledWith('Admin');
    });

    it('navigates to the Surveyor flow', () => {
        renderWithService(<WelcomeScreen />, createMockService());
        fireEvent.press(screen.getByText('Join as Surveyor'));
        expect(mockNavigate).toHaveBeenCalledWith('Surveyor');
    });

    describe('recent surveys menu', () => {
        it('reopens an admin survey on its status screen without a code', async () => {
            await recordRecentSurvey(survey, 'admin');
            const service = createMockService({ getSurveyContext: jest.fn().mockResolvedValue(buildContext({ survey })) });
            renderWithService(<WelcomeScreen />, service);
            await openMenu();

            fireEvent.press(await screen.findByLabelText('Open Dusk count - SW1A 1AA, 13/07/2026, 20:00'));

            await waitFor(() =>
                expect(mockNavigate).toHaveBeenCalledWith('Admin', { screen: 'SurveyStatusScreen', params: { surveyId: 'survey-1' } }),
            );
            await waitFor(() => expect(screen.queryByText('Your recent surveys')).not.toBeOnTheScreen());
        });

        it('first makes this device a member of a survey it used under 1.0', async () => {
            await AsyncStorage.setItem(RECENT_SURVEYS_KEY, JSON.stringify([{
                surveyId: 'survey-1', role: 'admin', name: 'Dusk count', postcode: 'SW1A 1AA',
                surveyCreatedAt: new Date().toISOString(), lastOpenedAt: new Date().toISOString(),
            }]));
            const order: string[] = [];
            const service = createMockService({
                adoptSurvey: jest.fn(async (_id: string, _role: 'admin' | 'surveyor') => { order.push('adopt'); return true; }),
                getSurveyContext: jest.fn(async (_id: string) => { order.push('read'); return buildContext({ survey }); }),
            });
            renderWithService(<WelcomeScreen />, service);
            await openMenu();
            fireEvent.press(await screen.findByLabelText('Open Dusk count - SW1A 1AA'));
            await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
            expect(order).toEqual(['adopt', 'read']);
            expect(service.adoptSurvey).toHaveBeenCalledWith('survey-1', 'admin');
        });

        it("doesn't adopt again a survey this version already joined", async () => {
            await recordRecentSurvey(survey, 'admin');
            const service = createMockService({ getSurveyContext: jest.fn().mockResolvedValue(buildContext({ survey })) });
            renderWithService(<WelcomeScreen />, service);
            await openMenu();
            fireEvent.press(await screen.findByLabelText('Open Dusk count - SW1A 1AA, 13/07/2026, 20:00'));
            await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
            expect(service.adoptSurvey).not.toHaveBeenCalled();
        });

        it('asks a returning surveyor to confirm the survey first', async () => {
            await recordRecentSurvey(survey, 'surveyor', 's-1');
            const context = buildContext({
                survey,
                surveyors: [buildSurveyor({ id: 's-1', status: 'done', locationId: 'location-1' })],
                locations: [buildLocation({ id: 'location-1' })],
            });
            renderWithService(<WelcomeScreen />, createMockService({ getSurveyContext: jest.fn().mockResolvedValue(context) }));
            await openMenu();

            fireEvent.press(await screen.findByLabelText('Open Dusk count - SW1A 1AA, 13/07/2026, 20:00'));

            await waitFor(() =>
                expect(mockNavigate).toHaveBeenCalledWith('Surveyor', {
                    screen: 'CodeConfirmationScreen',
                    params: { surveyId: 'survey-1', returning: true, surveyorId: 's-1' },
                }),
            );
        });

        it('confirms the survey without a surveyor when none is remembered', async () => {
            await recordRecentSurvey(survey, 'surveyor');
            renderWithService(<WelcomeScreen />, createMockService({
                getSurveyContext: jest.fn().mockResolvedValue(buildContext({ survey })),
            }));
            await openMenu();

            fireEvent.press(await screen.findByLabelText('Open Dusk count - SW1A 1AA, 13/07/2026, 20:00'));

            await waitFor(() =>
                expect(mockNavigate).toHaveBeenCalledWith('Surveyor', {
                    screen: 'CodeConfirmationScreen',
                    params: { surveyId: 'survey-1', returning: true, surveyorId: undefined },
                }),
            );
        });

        it('offers to remove a survey that can no longer be opened', async () => {
            const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
            await recordRecentSurvey(survey, 'admin');
            renderWithService(<WelcomeScreen />, createMockService({
                getSurveyContext: jest.fn().mockRejectedValue(new Error('Survey survey-1 not found')),
            }));
            await openMenu();

            fireEvent.press(await screen.findByLabelText('Open Dusk count - SW1A 1AA, 13/07/2026, 20:00'));
            fireEvent.press(await screen.findByText('Remove from list'));

            await waitFor(() => expect(screen.getByText('Surveys you create or join will appear here.')).toBeOnTheScreen());
            expect(await loadRecentSurveys()).toEqual([]);
            expect(mockNavigate).not.toHaveBeenCalled();
            errorSpy.mockRestore();
        });

        it('keeps a survey that failed to open when asked', async () => {
            const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
            await recordRecentSurvey(survey, 'admin');
            renderWithService(<WelcomeScreen />, createMockService({
                getSurveyContext: jest.fn().mockRejectedValue(new Error('offline')),
            }));
            await openMenu();

            fireEvent.press(await screen.findByLabelText('Open Dusk count - SW1A 1AA, 13/07/2026, 20:00'));
            fireEvent.press(await screen.findByText('Keep'));

            await waitFor(() => expect(screen.queryByText('Remove from list')).not.toBeOnTheScreen());
            expect(screen.getByLabelText('Open Dusk count - SW1A 1AA, 13/07/2026, 20:00')).toBeOnTheScreen();
            errorSpy.mockRestore();
        });

        // Re-rendering the gesture-handler rows is slow in Jest, so allow extra time under a parallel run.
        it('removes a survey after confirming', async () => {
            await recordRecentSurvey(survey, 'admin');
            renderWithService(<WelcomeScreen />, createMockService());
            await openMenu();

            fireEvent.press(await screen.findByLabelText('Remove Dusk count - SW1A 1AA, 13/07/2026, 20:00'));
            fireEvent.press(screen.getByText('Remove'));

            await waitFor(() => expect(screen.queryByLabelText('Open Dusk count - SW1A 1AA, 13/07/2026, 20:00')).not.toBeOnTheScreen(), { timeout: 10000 });
        }, 20000);

        it('closes the menu', async () => {
            renderWithService(<WelcomeScreen />, createMockService());
            await openMenu();
            fireEvent.press(screen.getByLabelText('Close recent surveys'));
            await waitFor(() => expect(screen.queryByText('Your recent surveys')).not.toBeOnTheScreen());
        });
    });
});

describe('WelcomeScreen footer', () => {
    // The wordmark used to be pinned separately at a fixed offset and sat on top
    // of the links on phones with a home indicator.
    it('stacks the BAPP wordmark above the links in one bottom column', () => {
        renderWithService(<WelcomeScreen />, createMockService());
        const bottom = screen.getByTestId('welcome-bottom');

        expect(within(bottom).getByText('BAPP')).toBeTruthy();
        expect(within(bottom).getByText('Privacy')).toBeTruthy();
        expect(StyleSheet.flatten(screen.getByText('BAPP').props.style).position).toBeUndefined();
    });

    it('links to the privacy notice and terms', () => {
        const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
        renderWithService(<WelcomeScreen />, createMockService());

        fireEvent.press(screen.getByText('Privacy'));
        fireEvent.press(screen.getByText('Terms'));

        expect(open).toHaveBeenCalledWith(PRIVACY_URL);
        expect(open).toHaveBeenCalledWith(TERMS_URL);
    });

    it('opens an email to support', () => {
        const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
        renderWithService(<WelcomeScreen />, createMockService());
        fireEvent.press(screen.getByText('Support'));
        expect(open).toHaveBeenCalledWith('mailto:support@bapp-app.com');
    });
});
