jest.mock('@services/export/exportSurvey', () => ({
    exportSurveyContext: jest.fn().mockResolvedValue({ fileName: 'x.zip', shared: true }),
}));

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { SurveyContext, SurveyService } from '@bapp/domain';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SurveyServiceProvider } from '@services/surveyServiceContext';
import { ActiveSurveyProvider } from '@services/ActiveSurveyProvider';
import { exportSurveyContext } from '@services/export/exportSurvey';
import { loadRecentSurveys, recordRecentSurvey } from '@services/recentSurveys';
import { buildContext, buildSurvey } from '../../helpers/factories';
import { createMockService } from '../../helpers/testUtils';

const context = buildContext({ survey: buildSurvey({ id: 'survey-1', name: 'Dusk count', createdAt: new Date() }) });

/** A service whose subscription can be told the survey was lost. */
function lossyService(isAdmin: boolean) {
    let lose: () => void = () => { };
    const service = createMockService({
        subscribeSurveyContext: jest.fn((_id: string, cb: (c: SurveyContext) => void, onLost?: () => void) => {
            cb(context);
            lose = onLost ?? (() => { });
            return jest.fn();
        }),
        isAdmin: jest.fn().mockReturnValue(isAdmin),
    });
    return { service, lose: () => act(() => lose()) };
}

const renderProvider = (service: ReturnType<typeof createMockService>, onLeave = jest.fn()) => {
    render(
        <SurveyServiceProvider value={service as unknown as SurveyService}>
            <ActiveSurveyProvider surveyId="survey-1" onLeave={onLeave}><></></ActiveSurveyProvider>
        </SurveyServiceProvider>,
    );
    return onLeave;
};

const MESSAGE = /This survey was deleted or this device's access to it was removed/;

beforeEach(async () => {
    await AsyncStorage.clear();
    jest.mocked(exportSurveyContext).mockClear();
});

describe('ActiveSurveyProvider when the survey is lost', () => {
    it('says so, then removes the survey from this device and leaves it', async () => {
        await recordRecentSurvey(context.survey, 'surveyor');
        const { service, lose } = lossyService(false);
        const onLeave = renderProvider(service);
        expect(screen.queryByText(MESSAGE)).toBeNull();

        lose();
        expect(screen.getByText('Survey no longer available')).toBeOnTheScreen();
        expect(screen.getByText(MESSAGE)).toBeOnTheScreen();
        expect(screen.queryByText('Export a copy')).toBeNull();

        fireEvent.press(screen.getByText('Remove from this device'));
        await waitFor(() => expect(onLeave).toHaveBeenCalled());
        expect(service.forgetSurvey).toHaveBeenCalledWith('survey-1');
        expect(await loadRecentSurveys()).toEqual([]);
    });

    it("lets an admin export what's on this device first", async () => {
        const { service, lose } = lossyService(true);
        const onLeave = renderProvider(service);
        lose();

        fireEvent.press(screen.getByText('Export a copy'));
        await waitFor(() => expect(exportSurveyContext).toHaveBeenCalledWith(service, context));
        expect(onLeave).not.toHaveBeenCalled();
        expect(screen.getByText(MESSAGE)).toBeOnTheScreen();
    });

    it('keeps the notice up if the export fails', async () => {
        jest.mocked(exportSurveyContext).mockRejectedValueOnce(new Error('no media'));
        const { service, lose } = lossyService(true);
        renderProvider(service);
        lose();
        fireEvent.press(screen.getByText('Export a copy'));
        expect(await screen.findByText(/Couldn't export/)).toBeOnTheScreen();
        expect(screen.getByText('Remove from this device')).toBeOnTheScreen();
    });
});
