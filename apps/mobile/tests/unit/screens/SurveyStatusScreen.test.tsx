jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

jest.mock('@services/export/exportSurvey', () => ({
    exportSurvey: jest.fn(),
}));

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import type { SurveyService } from '@bapp/domain';
import { SurveyServiceProvider } from '@services/surveyServiceContext';
import { ActiveSurveyProvider } from '@services/ActiveSurveyProvider';
import { Share } from 'react-native';
import { ConnectionRequiredError } from '@bapp/domain';
import { forgetRecentSurvey, loadRecentSurveys, recordRecentSurvey } from '@services/recentSurveys';
import { SurveyStatusScreen } from '@screens/Admin/SurveyStatusScreen';
import { exportSurvey } from '@services/export/exportSurvey';
import type { SurveyContext } from '@bapp/domain';
import { buildContext, buildSurvey, buildSurveyor } from '../../helpers/factories';
import {
    createMockService,
    mockSubscribeContext,
    renderWithActiveSurvey,
} from '../../helpers/testUtils';
import {
    mockNavigate,
    mockPush,
    resetNavigationMock,
    setRouteParams,
} from '../../helpers/reactNavigationMock';

const exportMock = exportSurvey as jest.Mock;

const contextWith = (survey = buildSurvey({ name: 'Dusk count' })) =>
    buildContext({
        survey,
        surveyors: [
            buildSurveyor({ id: 'surveyor-1', name: 'Ada', isLead: true, status: 'done' }),
            buildSurveyor({ id: 'surveyor-2', name: 'Ben', isLead: false, status: 'pending' }),
        ],
    });

const service = createMockService();

beforeEach(() => {
    resetNavigationMock();
    setRouteParams({ surveyId: 'survey-1' });
    service.subscribeSurveyContext = mockSubscribeContext(contextWith());
    exportMock.mockReset();
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
        cb(0);
        return 0 as unknown as number;
    });
});

describe('SurveyStatusScreen', () => {
    it('shows setup and surveyor skeletons until the survey has loaded', async () => {
        let emit: (ctx: SurveyContext) => void = () => { };
        service.subscribeSurveyContext = jest.fn((_id: string, cb: (ctx: SurveyContext) => void) => {
            emit = (ctx) => act(() => cb(ctx));
            return jest.fn();
        });
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        expect(screen.getByLabelText('Loading survey setup')).toBeOnTheScreen();
        expect(screen.getByLabelText('Loading surveyors')).toBeOnTheScreen();

        emit(contextWith());

        await waitFor(() => expect(screen.queryByLabelText('Loading surveyors')).not.toBeOnTheScreen());
        expect(screen.queryByLabelText('Loading survey setup')).not.toBeOnTheScreen();
        expect(screen.getByText('Lead Surveyor: Ada')).toBeOnTheScreen();
    });

    it('shows the surveyor code and shares an invite message', async () => {
        const shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        expect(await screen.findByText('BAT123')).toBeOnTheScreen();
        fireEvent.press(screen.getByLabelText('Share surveyor code'));

        await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(1));
        expect(shareSpy.mock.calls[0][0].message).toContain('Tap to join: https://join.bapp-app.com/j#BAT123');
    });

    it('shows each surveyor progress label and a setup dot in the header', async () => {
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        expect(await screen.findByText('Survey ended')).toBeOnTheScreen();
        expect(screen.getByText('Not started')).toBeOnTheScreen();
        // Default factory locations are absent, so both surveyors are missing setup.
        expect(screen.getAllByTestId('status-dot-missing').length).toBeGreaterThanOrEqual(2);
    });

    it('expands a surveyor to show their setup rows', async () => {
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        await screen.findByText('Ben');
        expect(screen.queryByText('Front view photo')).toBeNull();

        fireEvent.press(screen.getByLabelText('Ben'));

        expect(screen.getByLabelText('Ben').props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
        expect(screen.getByText('Front view photo')).toBeOnTheScreen();
        expect(screen.queryByText('Start weather')).toBeNull();
    });

    it('links to the results of a surveyor who has ended their survey', async () => {
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        await screen.findByText('Ben');

        fireEvent.press(screen.getByLabelText('Ben'));
        expect(screen.queryByText('See surveyor results')).toBeNull();

        fireEvent.press(screen.getByLabelText('Lead Surveyor: Ada'));
        fireEvent.press(screen.getByText('See surveyor results'));

        expect(mockNavigate).toHaveBeenCalledWith('SurveyorResultsScreen', {
            surveyId: 'survey-1',
            surveyorId: 'surveyor-1',
            locationId: '',
            viewOnly: true,
        });
    });

    it('lets the admin join the survey as a surveyor', async () => {
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        fireEvent.press(await screen.findByText('Join survey as surveyor'));

        expect(mockNavigate).toHaveBeenCalledWith('Surveyor', {
            screen: 'SelectSurveyorScreen',
            params: { surveyId: 'survey-1' },
        });
    });

    it('expands survey setup and edits each item', async () => {
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        await screen.findByText('Setup details');

        fireEvent.press(screen.getByLabelText('Survey setup'));
        expect(screen.getByText('Survey details')).toBeOnTheScreen();

        fireEvent.press(screen.getByLabelText('Edit Survey details'));
        expect(mockNavigate).toHaveBeenLastCalledWith('CreateSurvey', { surveyId: 'survey-1', editing: true });
        fireEvent.press(screen.getByLabelText('Edit Red line boundary'));
        expect(mockNavigate).toHaveBeenLastCalledWith('UploadRedLineBoundaryScreen', { surveyId: 'survey-1', editing: true });
        fireEvent.press(screen.getByLabelText('Edit Surveyors & locations'));
        expect(mockNavigate).toHaveBeenLastCalledWith('AddSurveyorScreen', { surveyId: 'survey-1', editing: true });
    });
    it('shows the survey, overall status and each surveyor', async () => {
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        expect(await screen.findByText('Dusk count - SW1A 1AA')).toBeOnTheScreen();
        expect(screen.getByText('1 of 2 surveyors completed')).toBeOnTheScreen();
        expect(screen.getByText('Lead Surveyor: Ada')).toBeOnTheScreen();
        expect(screen.getByText('Ben')).toBeOnTheScreen();
    });

    it('omits the postcode when the survey has none', async () => {
        service.subscribeSurveyContext = mockSubscribeContext(
            contextWith(buildSurvey({ name: 'No postcode', postcode: '' })),
        );
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        expect(await screen.findByText('No postcode')).toBeOnTheScreen();
    });

    it('exports and shares the survey without a message', async () => {
        exportMock.mockResolvedValue({ fileName: 'export.zip', shared: true });
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        fireEvent.press(await screen.findByText(/^Export & Share/));

        await waitFor(() => expect(exportMock).toHaveBeenCalledWith(service, 'survey-1'));
        await waitFor(() => expect(screen.queryByText('Generating export…')).not.toBeOnTheScreen());
        expect(screen.queryByText('Export ready')).toBeNull();
        expect(screen.queryByText('Export failed')).toBeNull();
    });

    it('tells the admin when sharing is unavailable', async () => {
        exportMock.mockResolvedValue({ fileName: 'export.zip', shared: false });
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        fireEvent.press(await screen.findByText(/^Export & Share/));

        expect(await screen.findByText('Export ready')).toBeOnTheScreen();
        expect(screen.getByText("Sharing isn't available on this device.")).toBeOnTheScreen();
        fireEvent.press(screen.getByText('OK'));
        await waitFor(() => expect(screen.queryByText('Export ready')).not.toBeOnTheScreen());
    });

    it('tells the admin when the export fails', async () => {
        exportMock.mockRejectedValue(new Error('boom'));
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        fireEvent.press(await screen.findByText(/^Export & Share/));

        expect(await screen.findByText('Export failed')).toBeOnTheScreen();
        expect(screen.getByText('Could not build the survey export. Please try again.')).toBeOnTheScreen();
    });

    it('shows a loading overlay and disables the button while exporting', async () => {
        let resolveExport: (value: { fileName: string; shared: boolean }) => void = () => { };
        exportMock.mockImplementation(
            () => new Promise((resolve) => { resolveExport = resolve; }),
        );
        renderWithActiveSurvey(<SurveyStatusScreen />, service);

        fireEvent.press(await screen.findByText(/^Export & Share/));

        expect(await screen.findByText('Generating export…')).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Exporting…'));

        await act(async () => {
            resolveExport({ fileName: 'export.zip', shared: true });
        });

        expect(exportMock).toHaveBeenCalledTimes(1);
        await waitFor(() =>
            expect(screen.queryByText('Generating export…')).toBeNull(),
        );
    });

    describe('date and times', () => {
        it('shows the survey date and times', async () => {
            renderWithActiveSurvey(<SurveyStatusScreen />, service);
            expect(await screen.findByText('13/07/2026')).toBeOnTheScreen();
            expect(screen.getByText('20:00')).toBeOnTheScreen();
            expect(screen.getByText('21:15')).toBeOnTheScreen();
            expect(screen.getByText('22:00')).toBeOnTheScreen();
        });

        it('shows when a date or time has not been set', async () => {
            service.subscribeSurveyContext = mockSubscribeContext(contextWith(
                buildSurvey({ date: null, startTime: null, sunsetTime: null, endTime: null }),
            ));
            renderWithActiveSurvey(<SurveyStatusScreen />, service);
            expect(await screen.findAllByText('Not set')).toHaveLength(4);
        });

        it.each(['Survey date', 'Start time', 'Sunrise/sunset time', 'End time'])(
            'opens the survey details editor from %s',
            async (label) => {
                renderWithActiveSurvey(<SurveyStatusScreen />, service);
                fireEvent.press(await screen.findByLabelText(`Edit ${label}`));
                expect(mockNavigate).toHaveBeenCalledWith('CreateSurvey', { surveyId: 'survey-1', editing: true });
            },
        );
    });
});

describe('SurveyStatusScreen deletion', () => {
    beforeEach(() => {
        service.deleteSurvey.mockReset().mockResolvedValue(undefined);
        service.isAdmin.mockReset().mockReturnValue(true);
    });

    it('shows when the survey is deleted automatically', async () => {
        service.subscribeSurveyContext = mockSubscribeContext(contextWith(buildSurvey({ expiresAt: new Date(2027, 1, 14) })));
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        expect(await screen.findByText(/Deleted automatically on 14 Feb 2027/)).toBeOnTheScreen();
    });

    it('deletes the survey for everyone after confirming, then leaves it', async () => {
        await recordRecentSurvey(buildSurvey(), 'admin');
        service.deleteSurvey.mockResolvedValue(undefined);
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        fireEvent.press(await screen.findByText('Delete survey'));
        expect(screen.getByText(/for everyone/)).toBeOnTheScreen();
        expect(service.deleteSurvey).not.toHaveBeenCalled();
        fireEvent.press(screen.getByText('Delete'));
        await waitFor(() => expect(service.deleteSurvey).toHaveBeenCalledWith('survey-1'));
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('Welcome'));
        expect(await loadRecentSurveys()).toEqual([]);
    });

    it('can be cancelled', async () => {
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        fireEvent.press(await screen.findByText('Delete survey'));
        fireEvent.press(screen.getByText('Cancel'));
        expect(service.deleteSurvey).not.toHaveBeenCalled();
    });

    it('explains that deleting needs a connection', async () => {
        service.deleteSurvey.mockRejectedValueOnce(new ConnectionRequiredError());
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        fireEvent.press(await screen.findByText('Delete survey'));
        fireEvent.press(screen.getByText('Delete'));
        expect(await screen.findByText(/needs a connection/i)).toBeOnTheScreen();
        expect(mockNavigate).not.toHaveBeenCalledWith('Welcome');
    });

    it('says so if deleting fails part-way, and that it can be tried again', async () => {
        service.deleteSurvey.mockRejectedValueOnce(new Error('boom'));
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        fireEvent.press(await screen.findByText('Delete survey'));
        fireEvent.press(screen.getByText('Delete'));
        expect(await screen.findByText(/try again/i)).toBeOnTheScreen();
    });

    it('is only offered to admins', async () => {
        service.isAdmin.mockReturnValue(false);
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        await screen.findByText(/Dusk count/);
        expect(screen.queryByText('Delete survey')).toBeNull();
    });
});

describe('SurveyStatusScreen visits', () => {
    const current = buildSurvey({ projectId: 'project-1', date: new Date(2027, 5, 14), startTime: null });
    const other = buildSurvey({ id: 'visit-2', projectId: 'project-1', date: new Date(2027, 7, 12), startTime: new Date(2027, 7, 12, 4, 30) });
    const openOther = 'See visit Dusk count - SW1A 1AA, 12/08/2027, 04:30';

    beforeEach(async () => {
        service.isAdmin.mockReset().mockReturnValue(true);
        service.subscribeSurveyContext = mockSubscribeContext(contextWith(current));
        for (const { surveyId, role } of await loadRecentSurveys()) await forgetRecentSurvey(surveyId, role);
    });

    it('offers another visit when there is only this one', async () => {
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        expect(await screen.findByText('This visit')).toBeOnTheScreen();
        expect(screen.queryByText(/Shows visits opened on this phone/)).toBeNull();
        fireEvent.press(screen.getByText('Add another visit'));
        expect(mockNavigate).toHaveBeenCalledWith('CreateSurvey', { visitOf: 'survey-1' });
    });

    it('is only shown to admins', async () => {
        service.isAdmin.mockReturnValue(false);
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        await screen.findByText('Date & Time');
        expect(screen.queryByText('Add another visit')).toBeNull();
    });

    it('opens another visit on top of this one, so Back returns here', async () => {
        await recordRecentSurvey(other, 'admin');
        service.getSurveyContext.mockResolvedValueOnce(contextWith(other));
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        fireEvent.press(await screen.findByLabelText(openOther));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('SurveyStatusScreen', { surveyId: 'visit-2' }));
        expect(screen.getByText(/enter its admin code/)).toBeOnTheScreen();
        expect(screen.getByTestId('visits-divider')).toBeOnTheScreen();
    });

    it('keeps showing its own visit while another is the active survey', async () => {
        const mockService = createMockService({
            subscribeSurveyContext: jest.fn((id: string, callback: (ctx: SurveyContext) => void) => {
                callback(contextWith(id === other.id ? other : current));
                return jest.fn();
            }),
        });
        const ui = (activeId: string) => (
            <SurveyServiceProvider value={mockService as unknown as SurveyService}>
                <ActiveSurveyProvider surveyId={activeId}>
                    <SurveyStatusScreen />
                </ActiveSurveyProvider>
            </SurveyServiceProvider>
        );
        const { rerender } = render(ui(current.id));
        await screen.findByText('This visit');
        rerender(ui(other.id));
        expect(screen.getByText('This visit')).toBeOnTheScreen();
        expect(screen.getAllByText('14/06/2027').length).toBeGreaterThan(0);
        expect(screen.queryByText('12/08/2027')).toBeNull();
    });

    it("says so when a visit can't be opened", async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        await recordRecentSurvey(other, 'admin');
        service.getSurveyContext.mockRejectedValueOnce(new Error('offline'));
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        fireEvent.press(await screen.findByLabelText(openOther));
        expect(await screen.findByText(/We couldn't open Dusk count - SW1A 1AA, 12\/08\/2027, 04:30/)).toBeOnTheScreen();
        fireEvent.press(screen.getByText('OK'));
        expect(mockPush).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it("says deleting one visit leaves the others", async () => {
        await recordRecentSurvey(other, 'admin');
        renderWithActiveSurvey(<SurveyStatusScreen />, service);
        await screen.findByLabelText(openOther);
        fireEvent.press(screen.getByText('Delete survey'));
        expect(screen.getByText(/Other visits to this site aren't deleted/)).toBeOnTheScreen();
    });
});
