jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

import { screen, fireEvent, waitFor } from '@testing-library/react-native';
import { SaveAdminCodeScreen } from '@screens/Admin/SaveAdminCodeScreen';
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

describe('SaveAdminCodeScreen', () => {
    it('displays the loaded admin code', async () => {
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({ survey: buildSurvey() }),
            ),
        });
        renderWithActiveSurvey(<SaveAdminCodeScreen />, service);
        await waitFor(() => expect(screen.getByText('ADMIN1')).toBeOnTheScreen());
    });

    it('explains what the admin code gives access to, leaving the deletion date to the share screen', async () => {
        const survey = buildSurvey({ expiresAt: new Date('2027-02-14T12:00:00Z') });
        renderWithActiveSurvey(<SaveAdminCodeScreen />, createMockService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ survey })),
        }));
        await waitFor(() => expect(screen.getByText('ADMIN1')).toBeOnTheScreen());
        expect(screen.getByText(/Anyone with the admin code can edit or delete this survey/)).toBeOnTheScreen();
        expect(screen.queryByText(/14 Feb 2027/)).toBeNull();
    });

    it('continues to the upload boundary screen', async () => {
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({ survey: buildSurvey() }),
            ),
        });
        renderWithActiveSurvey(<SaveAdminCodeScreen />, service);

        await waitFor(() => expect(screen.getByText('ADMIN1')).toBeOnTheScreen());
        fireEvent.press(screen.getByText('Continue'));
        expect(mockNavigate).toHaveBeenCalledWith('UploadRedLineBoundaryScreen', {
            surveyId: 'survey-1',
        });
    });
});

it('reminds the admin that another visit has a new code', async () => {
    const visit = { boundaryCopied: true };
    setRouteParams({ surveyId: 'survey-1', visit });
    renderWithActiveSurvey(<SaveAdminCodeScreen />, createMockService());
    await screen.findByText('ADMIN1');
    expect(screen.getByText(/Other admins need this new admin code/)).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Continue'));
    expect(mockNavigate).toHaveBeenCalledWith('UploadRedLineBoundaryScreen', { surveyId: 'survey-1', visit });
});
