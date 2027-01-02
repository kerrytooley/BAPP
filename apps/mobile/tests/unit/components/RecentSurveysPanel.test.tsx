import { render, screen, fireEvent } from '@testing-library/react-native';
import { RecentSurveysPanel, type RecentSurveysPanelProps } from '@components/Navigation/RecentSurveysPanel';
import type { RecentSurvey } from '@services/recentSurveys';

const survey = (overrides: Partial<RecentSurvey> = {}): RecentSurvey => ({
    surveyId: 'survey-1',
    role: 'admin',
    name: 'Dusk count',
    postcode: 'SW1A 1AA',
    surveyCreatedAt: '2026-10-01T00:00:00.000Z',
    lastOpenedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
});

const renderPanel = (props: Partial<RecentSurveysPanelProps> = {}) => {
    const handlers = {
        onClose: jest.fn(),
        onOpen: jest.fn(),
        onRemove: jest.fn(),
        onDismissFailure: jest.fn(),
    };
    render(<RecentSurveysPanel visible surveys={[]} {...handlers} {...props} />);
    return handlers;
};

describe('RecentSurveysPanel', () => {
    it('shows an empty state', () => {
        renderPanel();
        expect(screen.getByText('Your recent surveys')).toBeOnTheScreen();
        expect(screen.getByText('Surveys you create or join will appear here.')).toBeOnTheScreen();
    });

    it('groups surveys under Admin and Surveyor as "name - postcode"', () => {
        renderPanel({
            surveys: [survey(), survey({ surveyId: 'survey-2', role: 'surveyor', name: null, postcode: null })],
        });
        expect(screen.getByText('Admin')).toBeOnTheScreen();
        expect(screen.getByText('Surveyor')).toBeOnTheScreen();
        expect(screen.getByText('Dusk count - SW1A 1AA')).toBeOnTheScreen();
        expect(screen.getByText('Untitled survey')).toBeOnTheScreen();
    });

    it('opens, removes and closes', () => {
        const handlers = renderPanel({ surveys: [survey()] });
        expect(screen.getByText('Swipe left on a survey to remove it.')).toBeOnTheScreen();
        fireEvent.press(screen.getByLabelText('Open Dusk count - SW1A 1AA'));
        expect(handlers.onOpen).toHaveBeenCalledWith(survey());
        fireEvent.press(screen.getByLabelText('Remove Dusk count - SW1A 1AA'));
        expect(screen.getByText('Remove from recent surveys?')).toBeOnTheScreen();
        expect(handlers.onRemove).not.toHaveBeenCalled();
        fireEvent.press(screen.getByText('Remove'));
        expect(handlers.onRemove).toHaveBeenCalledWith(survey());
        expect(screen.queryByText('Remove from recent surveys?')).toBeNull();
        fireEvent.press(screen.getByTestId('recent-surveys-backdrop'));
        fireEvent.press(screen.getByLabelText('Close recent surveys'));
        expect(handlers.onClose).toHaveBeenCalledTimes(2);
    });

    it('keeps a survey when removal is cancelled', () => {
        const handlers = renderPanel({ surveys: [survey()] });
        fireEvent.press(screen.getByLabelText('Remove Dusk count - SW1A 1AA'));
        fireEvent.press(screen.getByText('Cancel'));
        expect(screen.queryByText('Remove from recent surveys?')).toBeNull();
        expect(handlers.onRemove).not.toHaveBeenCalled();
    });

    it('shows 10 per section and expands with See more', () => {
        const many = Array.from({ length: 12 }, (_, i) => survey({ surveyId: `s${i}`, name: `Survey ${i}`, postcode: null }));
        renderPanel({ surveys: many });
        expect(screen.queryByText('Survey 10')).toBeNull();
        fireEvent.press(screen.getByText('See more (2)'));
        expect(screen.getByText('Survey 11')).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Show less'));
        expect(screen.queryByText('Survey 11')).toBeNull();
    });

    it('shows the opening survey as busy with a bat loader and blocks other taps', () => {
        const handlers = renderPanel({ surveys: [survey()], opening: survey() });
        expect(screen.getByLabelText('Open Dusk count - SW1A 1AA')).toBeDisabled();
        expect(screen.getByLabelText('Open Dusk count - SW1A 1AA')).toBeBusy();
        expect(screen.getByTestId('recent-survey-opening', { includeHiddenElements: true })).toBeTruthy();
        fireEvent.press(screen.getByLabelText('Open Dusk count - SW1A 1AA'));
        expect(handlers.onOpen).not.toHaveBeenCalled();
    });

    it('offers to remove or keep a survey that failed to open', () => {
        const handlers = renderPanel({ surveys: [survey()], failed: survey() });
        expect(screen.getByText(/We couldn't open Dusk count - SW1A 1AA/)).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Remove from list'));
        expect(handlers.onRemove).toHaveBeenCalledWith(survey());
        fireEvent.press(screen.getByText('Keep'));
        expect(handlers.onDismissFailure).toHaveBeenCalled();
    });
});

describe('RecentSurveysPanel visits', () => {
    const day = (hours = 0) => new Date(2027, 7, 12, hours, 30).toISOString();
    const visit = (surveyId: string, overrides: Partial<RecentSurvey> = {}) => survey({
        surveyId, role: 'surveyor', projectId: 'project-1', surveyDate: day(), startTime: null, ...overrides,
    });
    const dawn = visit('dawn', { startTime: day(4) });
    const dusk = visit('dusk', { startTime: day(20) });

    it('adds the date to a survey with one visit', () => {
        const handlers = renderPanel({ surveys: [dawn] });
        expect(screen.getByText('12/08/2027, 04:30')).toBeOnTheScreen();
        fireEvent.press(screen.getByLabelText('Open Dusk count - SW1A 1AA, 12/08/2027, 04:30'));
        expect(handlers.onOpen).toHaveBeenCalledWith(dawn);
    });

    it.each(['admin', 'surveyor'] as const)('groups an %s\'s visits, closed until tapped, and opens the right one', (role) => {
        const visits = [{ ...dawn, role }, { ...dusk, role }];
        const handlers = renderPanel({ surveys: visits });
        const heading = screen.getByLabelText('Dusk count - SW1A 1AA, 2 visits');
        expect(heading).toBeCollapsed();
        expect(screen.queryByText('12/08/2027, 20:30')).toBeNull();

        fireEvent.press(heading);
        expect(screen.getByLabelText('Dusk count - SW1A 1AA, 2 visits')).toBeExpanded();
        fireEvent.press(screen.getByLabelText('Open Dusk count - SW1A 1AA, 12/08/2027, 20:30'));
        expect(handlers.onOpen).toHaveBeenCalledWith(visits[1]);

        fireEvent.press(screen.getByLabelText('Dusk count - SW1A 1AA, 2 visits'));
        expect(screen.queryByText('12/08/2027, 20:30')).toBeNull();
    });

    it("shows a visit's own name when it differs from the heading", () => {
        renderPanel({ surveys: [dawn, visit('renamed', { name: 'Mill annexe' })] });
        fireEvent.press(screen.getByLabelText('Dusk count - SW1A 1AA, 2 visits'));
        expect(screen.getByText('Mill annexe - SW1A 1AA')).toBeOnTheScreen();
    });

    it('removes one visit, naming which', () => {
        const handlers = renderPanel({ surveys: [dawn, dusk] });
        fireEvent.press(screen.getByLabelText('Dusk count - SW1A 1AA, 2 visits'));
        fireEvent.press(screen.getByLabelText('Remove Dusk count - SW1A 1AA, 12/08/2027, 04:30'));
        expect(screen.getByText(/^Dusk count - SW1A 1AA, 12\/08\/2027, 04:30 will be removed/)).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Remove'));
        expect(handlers.onRemove).toHaveBeenCalledWith(dawn);
    });

    it("names the visit that couldn't be opened", () => {
        renderPanel({ surveys: [dawn, dusk], failed: dusk });
        expect(screen.getByText(/We couldn't open Dusk count - SW1A 1AA, 12\/08\/2027, 20:30\./)).toBeOnTheScreen();
    });

    it('counts a group as one of the 10 shown', () => {
        const others = Array.from({ length: 10 }, (_, i) => visit(`s${i}`, { projectId: `other-${i}`, name: `Survey ${i}` }));
        renderPanel({ surveys: [dawn, dusk, ...others] });
        expect(screen.getByText('See more (1)')).toBeOnTheScreen();
    });
});
