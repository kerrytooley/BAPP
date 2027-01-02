jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

import { screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ShareCodeScreen } from '@screens/Admin/ShareCodeScreen';
import { buildContext, buildSurvey } from '../../helpers/factories';
import {
    createMockService,
    mockSubscribeContext,
    renderWithActiveSurvey,
} from '../../helpers/testUtils';
import {
    mockNavigate,
    resetNavigationMock,
    setRouteParams,
} from '../../helpers/reactNavigationMock';

beforeEach(() => {
    resetNavigationMock();
    setRouteParams({ surveyId: 'survey-1' });
});

describe('ShareCodeScreen', () => {
    it('displays the loaded surveyor code', async () => {
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({ survey: buildSurvey() }),
            ),
        });
        renderWithActiveSurvey(<ShareCodeScreen />, service);
        await waitFor(() => expect(screen.getByText('BAT123')).toBeOnTheScreen());
    });

    it('returns home when the button is pressed', () => {
        renderWithActiveSurvey(<ShareCodeScreen />, createMockService());
        fireEvent.press(screen.getByText('Return Home'));
        expect(mockNavigate).toHaveBeenCalledWith('Welcome');
    });

    it("tells the admin what surveyors who join will share, and when it's deleted", async () => {
        const survey = buildSurvey({ expiresAt: new Date('2027-02-14T12:00:00Z') });
        renderWithActiveSurvey(<ShareCodeScreen />, createMockService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ survey })),
        }));
        expect(await screen.findByText(/Surveyors who join add their name and observations to this survey/)).toBeOnTheScreen();
        expect(screen.getByText(/All data from this survey will be deleted on 14 Feb 2027/)).toBeOnTheScreen();
    });

    it('still warns that surveys are deleted when there is no deletion date', async () => {
        const survey = buildSurvey({ expiresAt: null });
        renderWithActiveSurvey(<ShareCodeScreen />, createMockService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ survey })),
        }));
        await waitFor(() => expect(screen.getByText('BAT123')).toBeOnTheScreen());
        expect(screen.getByText('Surveys are deleted automatically. Download the report to keep a copy.')).toBeOnTheScreen();
        expect(screen.queryByText(/All data from this survey will be deleted/)).toBeNull();
    });
});

it('for another visit, shows only the new code reminder, with the data notices behind an info button', async () => {
    setRouteParams({ surveyId: 'survey-1', visit: { boundaryCopied: true } });
    renderWithActiveSurvey(<ShareCodeScreen />, createMockService());
    await screen.findByText('BAT123');
    expect(screen.getByText(/will need this new code/)).toBeOnTheScreen();
    expect(screen.queryByText(/Surveyors who join/)).toBeNull();
    fireEvent.press(screen.getByLabelText('About survey data'));
    expect(screen.getByText(/Surveyors who join/)).toBeOnTheScreen();
    expect(screen.getByText(/deleted/)).toBeOnTheScreen();
});

it('has no new code reminder or info button for a first survey', async () => {
    renderWithActiveSurvey(<ShareCodeScreen />, createMockService());
    await screen.findByText('BAT123');
    expect(screen.queryByText(/need this new code/)).toBeNull();
    expect(screen.queryByLabelText('About survey data')).toBeNull();
});
