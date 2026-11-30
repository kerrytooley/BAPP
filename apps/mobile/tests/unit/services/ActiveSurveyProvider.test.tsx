import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { SurveyContext, SurveyService, Unsubscribe } from '@bapp/domain';
import { SurveyServiceProvider } from '@services/surveyServiceContext';
import { ActiveSurveyProvider, useActiveSurvey } from '@services/ActiveSurveyProvider';
import { buildContext, buildSurvey } from '../../helpers/factories';
import { createMockService } from '../../helpers/testUtils';

function Probe() {
    const { context } = useActiveSurvey();
    return <Text>{context ? context.survey.name : 'none'}</Text>;
}

const contextFor = (id: string, name: string) =>
    buildContext({ survey: buildSurvey({ id, name }) });

const renderProvider = (service: ReturnType<typeof createMockService>, surveyId?: string) => {
    const ui = (id?: string) => (
        <SurveyServiceProvider value={service as unknown as SurveyService}>
            <ActiveSurveyProvider surveyId={id}><Probe /></ActiveSurveyProvider>
        </SurveyServiceProvider>
    );
    const result = render(ui(surveyId));
    return { rerender: (id?: string) => result.rerender(ui(id)) };
};

describe('ActiveSurveyProvider', () => {
    it("does not expose the previous survey's context while the new one loads", () => {
        const emitters: Record<string, (ctx: SurveyContext) => void> = {};
        const service = createMockService({
            subscribeSurveyContext: jest.fn((id: string, cb: (ctx: SurveyContext) => void): Unsubscribe => {
                emitters[id] = cb;
                if (id === 'old') cb(contextFor('old', 'Old survey'));
                return jest.fn();
            }),
        });
        const { rerender } = renderProvider(service, 'old');
        expect(screen.getByText('Old survey')).toBeOnTheScreen();

        rerender('new');
        expect(screen.getByText('none')).toBeOnTheScreen();

        act(() => emitters.new(contextFor('new', 'New survey')));
        expect(screen.getByText('New survey')).toBeOnTheScreen();
    });
});
