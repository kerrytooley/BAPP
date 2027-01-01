jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

import { View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import type { ReactElement } from 'react';
import { act, screen, fireEvent, waitFor, within } from '@testing-library/react-native';
import { CreateSurvey } from '@screens/Admin/CreateSurvey';
import { ValidationError } from '@bapp/domain';
import { loadRecentSurveys, recordRecentSurvey } from '@services/recentSurveys';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasAcceptedTerms, recordTermsAccepted } from '@services/legal';
import {
    createMockService,
    mockSubscribeContext,
    renderWithActiveSurvey,
    type MockSurveyService,
} from '../../helpers/testUtils';
import { buildContext, buildSurvey } from '../../helpers/factories';
import { jsonResponse, markSite, mockPostcodes } from '../../helpers/sitePin';
import {
    mockNavigate,
    mockPopTo,
    resetNavigationMock,
    setRouteParams,
} from '../../helpers/reactNavigationMock';

const renderWithService = (ui: ReactElement, service: MockSurveyService) =>
    renderWithActiveSurvey(ui, service, undefined);

beforeEach(() => {
    resetNavigationMock();
    setRouteParams({ surveyId: 'survey-1' });
});

describe('CreateSurvey in edit mode', () => {
    const existing = buildSurvey({ name: 'Dusk count', postcode: 'SW1A 1AA' });
    const editService = () => createMockService({
        subscribeSurveyContext: mockSubscribeContext(buildContext({ survey: existing })),
    });

    beforeEach(() => setRouteParams({ surveyId: 'survey-1', editing: true }));

    it('prefills the existing details', async () => {
        renderWithActiveSurvey(<CreateSurvey />, editService());
        expect(screen.getByText('Edit Survey Details')).toBeOnTheScreen();
        await waitFor(() => expect(screen.getByDisplayValue('Dusk count')).toBeOnTheScreen());
        expect(screen.getByDisplayValue('SW1A 1AA')).toBeOnTheScreen();
    });

    it('saves to the existing survey and returns to survey status', async () => {
        const service = editService();
        renderWithActiveSurvey(<CreateSurvey />, service);
        await waitFor(() => expect(screen.getByDisplayValue('Dusk count')).toBeOnTheScreen());

        fireEvent.changeText(screen.getByDisplayValue('Dusk count'), 'Dawn count');
        fireEvent.press(screen.getByText('Save'));

        await waitFor(() =>
            expect(service.updateSurvey).toHaveBeenCalledWith('survey-1', expect.objectContaining({ name: 'Dawn count' })),
        );
        expect(service.createSurvey).not.toHaveBeenCalled();
        expect(mockPopTo).toHaveBeenCalledWith('SurveyStatusScreen', { surveyId: 'survey-1' });
    });

    it('lets an already-started survey be edited without changing its start', async () => {
        const started = buildSurvey({
            name: 'Dusk count',
            date: new Date(2020, 0, 1),
            startTime: new Date(2020, 0, 1, 20, 0),
            endTime: new Date(2020, 0, 1, 22, 0),
        });
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ survey: started })),
        });
        renderWithActiveSurvey(<CreateSurvey />, service);
        await waitFor(() => expect(screen.getByDisplayValue('Dusk count')).toBeOnTheScreen());

        expect(screen.queryByText('Survey start must be in the future')).toBeNull();
        expect(screen.getByLabelText('Save')).toBeEnabled();
    });

    it('shows "Saving survey…" and locks both buttons while the save is in flight', async () => {
        let finish!: () => void;
        const service = editService();
        service.updateSurvey.mockReturnValue(new Promise((resolve) => { finish = () => resolve(existing); }));
        renderWithActiveSurvey(<CreateSurvey />, service);
        await waitFor(() => expect(screen.getByDisplayValue('Dusk count')).toBeOnTheScreen());

        fireEvent.press(screen.getByText('Save'));

        expect(await screen.findByText('Saving survey…')).toBeOnTheScreen();
        expect(screen.getByRole('button', { name: 'Save' })).toBeBusy();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
        fireEvent.press(screen.getByText('Save'));
        expect(service.updateSurvey).toHaveBeenCalledTimes(1);

        await act(async () => finish());
        expect(mockPopTo).toHaveBeenCalledWith('SurveyStatusScreen', { surveyId: 'survey-1' });
    });

    it('cancels back to survey status without saving', async () => {
        const service = editService();
        renderWithActiveSurvey(<CreateSurvey />, service);
        await waitFor(() => expect(screen.getByDisplayValue('Dusk count')).toBeOnTheScreen());

        fireEvent.press(screen.getByText('Cancel'));

        expect(service.updateSurvey).not.toHaveBeenCalled();
        expect(mockPopTo).toHaveBeenCalledWith('SurveyStatusScreen', { surveyId: 'survey-1' });
    });
});

describe('CreateSurvey', () => {
    beforeEach(() => recordTermsAccepted());

    it('renders all survey detail inputs', () => {
        renderWithService(<CreateSurvey />, createMockService());
        expect(screen.getByPlaceholderText('Input survey name')).toBeOnTheScreen();
        expect(screen.getByPlaceholderText('Input survey postcode')).toBeOnTheScreen();
        expect(screen.getByText('Survey Date')).toBeOnTheScreen();
        expect(screen.getByText('Start Time')).toBeOnTheScreen();
        expect(screen.getByText('End Time')).toBeOnTheScreen();
    });

    it('saves the entered details and navigates on continue', async () => {
        const service = createMockService();
        renderWithService(<CreateSurvey />, service);
        fireEvent.changeText(
            screen.getByPlaceholderText('Input survey name'),
            '  Dusk count ',
        );
        fireEvent.changeText(
            screen.getByPlaceholderText('Input survey postcode'),
            'SW1A 1AA',
        );
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() =>
            expect(service.updateSurvey).toHaveBeenCalledWith('survey-1', {
                name: 'Dusk count',
                postcode: 'SW1A 1AA',
                sitePin: null,
                date: null,
                startTime: null,
                endTime: null,
                sunsetTime: null,
            }),
        );
        expect(mockNavigate).toHaveBeenCalledWith('SaveAdminCodeScreen', {
            surveyId: 'survey-1',
        });
        await waitFor(async () =>
            expect(await loadRecentSurveys()).toEqual([
                expect.objectContaining({ surveyId: 'survey-1', role: 'admin' }),
            ]),
        );
    });

    it('does not navigate when the update fails', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        const service = createMockService({
            updateSurvey: jest.fn().mockRejectedValue(new Error('nope')),
        });
        renderWithService(<CreateSurvey />, service);
        fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(errorSpy).toHaveBeenCalled());
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('requires a survey name, but only says so once Continue is pressed', () => {
        const service = createMockService();
        renderWithService(<CreateSurvey />, service);
        const nameInput = screen.getByPlaceholderText('Input survey name');
        fireEvent.changeText(nameInput, '   ');
        expect(screen.queryByText('Survey name is required')).toBeNull();

        fireEvent.press(screen.getByText('Continue'));
        expect(screen.getByText('Survey name is required')).toBeOnTheScreen();
        expect(service.createSurvey).not.toHaveBeenCalled();

        fireEvent.changeText(nameInput, 'Dusk count');
        expect(screen.queryByText('Survey name is required')).toBeNull();
    });

    it('rejects a postcode with special characters on Continue', () => {
        const service = createMockService();
        renderWithService(<CreateSurvey />, service);
        fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');
        const postcodeInput = screen.getByPlaceholderText('Input survey postcode');
        fireEvent.changeText(postcodeInput, 'SW1A-1AA!');
        expect(screen.queryByText('Enter a valid UK postcode, e.g. SW1A 1AA')).toBeNull();

        fireEvent.press(screen.getByText('Continue'));
        expect(screen.getByText('Enter a valid UK postcode, e.g. SW1A 1AA')).toBeOnTheScreen();
        expect(service.createSurvey).not.toHaveBeenCalled();

        fireEvent.changeText(postcodeInput, 'SW1A 1AA');
        expect(screen.queryByText('Enter a valid UK postcode, e.g. SW1A 1AA')).toBeNull();
    });

    it('allows the survey to start now but not in the past', () => {
        jest.useFakeTimers({ now: new Date(2026, 9, 11, 18, 0, 30) });
        try {
            const service = createMockService();
            renderWithService(<CreateSurvey />, service);
            fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');
            fireEvent.press(screen.getByText('DD/MM/YYYY'));

            // Opening an empty time picker seeds it with the current time, which is allowed.
            fireEvent.press(screen.getAllByText('HH:MM')[0]);
            jest.setSystemTime(new Date(2026, 9, 11, 18, 2));
            expect(screen.queryByText("Survey start can't be in the past")).toBeNull();

            fireEvent.press(screen.getByText('Continue'));
            expect(screen.getByText("Survey start can't be in the past")).toBeOnTheScreen();
            expect(service.createSurvey).not.toHaveBeenCalled();
        } finally {
            jest.useRealTimers();
        }
    });

    it('requires the sunrise/sunset time to be after the start time', () => {
        renderWithService(<CreateSurvey />, createMockService());
        fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');
        const [start, sunset] = screen.getAllByText('HH:MM');
        fireEvent.press(start);
        fireEvent.press(sunset);
        expect(screen.queryByText('Sunrise/sunset time must be within 12 hours after the start time')).toBeNull();

        fireEvent.press(screen.getByText('Continue'));
        expect(screen.getByText('Sunrise/sunset time must be within 12 hours after the start time')).toBeOnTheScreen();
    });

    it('requires the end time to be after the start time', () => {
        renderWithService(<CreateSurvey />, createMockService());
        fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');
        const [start, , end] = screen.getAllByText('HH:MM');
        fireEvent.press(start);
        fireEvent.press(end);
        expect(screen.queryByText('End time must be within 12 hours after the start time')).toBeNull();

        fireEvent.press(screen.getByText('Continue'));
        expect(screen.getByText('End time must be within 12 hours after the start time')).toBeOnTheScreen();
    });

    it('saves an empty postcode as null', async () => {
        const service = createMockService();
        renderWithService(<CreateSurvey />, service);
        fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() =>
            expect(service.updateSurvey).toHaveBeenCalledWith(
                'survey-1',
                expect.objectContaining({ postcode: null }),
            ),
        );
    });

    it('reuses a created survey after an update failure', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        const service = createMockService({
            createSurvey: jest.fn().mockResolvedValue({
                id: 'created-survey',
            }),
            updateSurvey: jest.fn()
                .mockRejectedValueOnce(new Error('nope'))
                .mockResolvedValueOnce({}),
        });
        renderWithService(<CreateSurvey />, service);
        fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');

        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(errorSpy).toHaveBeenCalled());
        fireEvent.press(screen.getByText('Continue'));

        await waitFor(() =>
            expect(service.updateSurvey).toHaveBeenCalledTimes(2),
        );
        expect(service.createSurvey).toHaveBeenCalledTimes(1);
        expect(mockNavigate).toHaveBeenCalledWith('SaveAdminCodeScreen', {
            surveyId: 'created-survey',
        });
    });

    it('ignores scroll requests for fields that have not been laid out', () => {
        renderWithService(<CreateSurvey />, createMockService());
        fireEvent.press(screen.getByText('DD/MM/YYYY'));
        expect(screen.getByText('Survey Date')).toBeOnTheScreen();
    });

    it('scrolls a laid-out field into view when its picker opens', () => {
        jest.useFakeTimers();
        try {
            renderWithService(<CreateSurvey />, createMockService());
            screen
                .UNSAFE_getAllByType(View)
                .filter((node) => typeof node.props.onLayout === 'function')
                .forEach((node) =>
                    fireEvent(node, 'layout', { nativeEvent: { layout: { y: 200 } } }),
                );
            fireEvent.press(screen.getByText('DD/MM/YYYY'));
            screen
                .getAllByText('HH:MM')
                .forEach((picker) => fireEvent.press(picker));
            jest.runAllTimers();
            expect(screen.getByText('Survey Date')).toBeOnTheScreen();
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('CreateSurvey dusk and dawn times', () => {
    const LONDON = 'SW1A 1AA';
    const CREDIT = /Contains Ordnance Survey data/;
    const existing = (overrides = {}) => buildSurvey({
        name: 'Dusk count',
        postcode: LONDON,
        date: new Date(2099, 5, 21),
        startTime: new Date(2099, 5, 21, 20, 0),
        sunsetTime: new Date(2099, 5, 21, 20, 30),
        endTime: new Date(2099, 5, 21, 22, 0),
        ...overrides,
    });

    const setPostcode = (postcode: string) =>
        fireEvent.changeText(screen.getByPlaceholderText('Input survey postcode'), postcode);
    const choose = (label: 'Dusk' | 'Dawn') => fireEvent.press(screen.getByRole('radio', { name: label }));
    const pick = (testID: string, value: Date) => {
        fireEvent.press(screen.getByTestId(testID));
        fireEvent(screen.UNSAFE_getByType(DateTimePicker), 'change', { type: 'set' }, value);
        fireEvent.press(screen.getByTestId(testID));
    };
    const setDate = (month: number, day: number) => pick('survey-date-input', new Date(2099, month, day));
    const setStart = (hours: number, minutes: number) =>
        pick('survey-start-time-input', new Date(2099, 5, 21, hours, minutes));
    const shownTime = (field: 'start' | 'sunset' | 'end') =>
        within(screen.getByTestId(`survey-${field}-time-input`)).getByText(/^(\d\d:\d\d|HH:MM)$/).props.children;
    const shownTimes = () => [shownTime('start'), shownTime('sunset'), shownTime('end')];

    const openNew = () => renderWithService(<CreateSurvey />, createMockService());
    const openExisting = async (overrides = {}) => {
        setRouteParams({ surveyId: 'survey-1', editing: true });
        renderWithActiveSurvey(<CreateSurvey />, createMockService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ survey: existing(overrides) })),
        }));
        await waitFor(() => expect(screen.getByDisplayValue('Dusk count')).toBeOnTheScreen());
    };

    it('fills nothing in until a type is chosen', () => {
        openNew();
        setPostcode(LONDON);
        setDate(5, 21);
        expect(shownTimes()).toEqual(['HH:MM', 'HH:MM', 'HH:MM']);
        expect(screen.getByText('Sunrise/Sunset Time')).toBeOnTheScreen();
    });

    it('says what is missing, then fills the times in once it is added', () => {
        openNew();
        choose('Dusk');
        expect(screen.getByText('Add the full postcode and the date to fill in the times.')).toBeOnTheScreen();
        setPostcode(LONDON);
        expect(screen.getByText('Add the date to fill in the times.')).toBeOnTheScreen();
        setDate(5, 21);

        expect(shownTimes()).not.toContain('HH:MM');
        expect(screen.queryByText(/to fill in the times/)).toBeNull();
        expect(screen.getByText('Sunset Time')).toBeOnTheScreen();
        expect(screen.getByText('15 minutes before sunset')).toBeOnTheScreen();
        expect(screen.getByText('1 hr 30 min after sunset')).toBeOnTheScreen();
    });

    it('keeps the postcode data credit behind an info button', () => {
        openNew();
        setPostcode(LONDON);
        setDate(5, 21);
        expect(screen.queryByLabelText('Postcode data credits')).toBeNull();
        choose('Dusk');
        expect(screen.queryByText(CREDIT)).toBeNull();

        fireEvent.press(screen.getByLabelText('Postcode data credits'));
        expect(screen.getByText(CREDIT)).toBeOnTheScreen();
        fireEvent.press(screen.getByLabelText('Postcode data credits'));
        expect(screen.queryByText(CREDIT)).toBeNull();
    });

    it('asks for times to be entered where they cannot be calculated', () => {
        openNew();
        choose('Dusk');
        setDate(5, 21);
        expect(screen.getByText('Add the full postcode to fill in the times.')).toBeOnTheScreen();
        setPostcode('BT1 1AA');
        expect(screen.getByText("Times can't be calculated for this postcode. Mark the site on a map, or enter them yourself.")).toBeOnTheScreen();
        expect(shownTimes()).toEqual(['HH:MM', 'HH:MM', 'HH:MM']);
    });

    it('leaves the other times alone when one is edited, and updates its info text', () => {
        openNew();
        setPostcode(LONDON);
        setDate(5, 21);
        choose('Dusk');
        const [, sunset, end] = shownTimes();
        const [hours, minutes] = sunset.split(':').map(Number);
        setStart(hours, minutes - 8);

        expect(shownTimes().slice(1)).toEqual([sunset, end]);
        expect(screen.getByText('8 minutes before sunset')).toBeOnTheScreen();
        expect(screen.queryByText('15 minutes before sunset')).toBeNull();
    });

    it('keeps an edited time, and recalculates the rest, when the date changes', () => {
        openNew();
        setPostcode(LONDON);
        setDate(5, 21);
        choose('Dusk');
        const summer = shownTimes();
        setStart(20, 0);
        setDate(11, 21);

        expect(shownTime('start')).toBe('20:00');
        expect(shownTime('sunset')).toMatch(/^15:/);
        expect(shownTime('end')).not.toBe(summer[2]);
    });

    it('clears calculated times when the postcode moves somewhere they cannot be calculated', () => {
        openNew();
        setPostcode(LONDON);
        setDate(5, 21);
        choose('Dusk');
        setStart(20, 0);
        setPostcode('BT1 1AA');
        expect(shownTimes()).toEqual(['20:00', 'HH:MM', 'HH:MM']);
    });

    it('replaces every time, edits included, when switching between dusk and dawn', () => {
        openNew();
        setPostcode(LONDON);
        setDate(5, 21);
        choose('Dusk');
        setStart(20, 0);
        choose('Dawn');

        expect(shownTime('start')).toMatch(/^03:/);
        expect(shownTime('sunset')).toMatch(/^04:/);
        expect(screen.getByText('Sunrise Time')).toBeOnTheScreen();
        expect(screen.getByText('1 hr 30 min before sunrise')).toBeOnTheScreen();
        expect(screen.getByText('15 minutes after sunrise')).toBeOnTheScreen();
    });

    it('keeps times entered before a type is chosen', () => {
        openNew();
        setPostcode(LONDON);
        setDate(5, 21);
        setStart(20, 0);
        choose('Dusk');
        expect(shownTime('start')).toBe('20:00');
        expect(shownTime('sunset')).toMatch(/^21:/);
    });

    it('keeps saved times when editing a survey, and offers the calculated ones', async () => {
        await openExisting();
        expect(screen.getByRole('radio', { name: 'Dusk' })).toBeSelected();
        setDate(11, 21);
        expect(shownTimes()).toEqual(['20:00', '20:30', '22:00']);
        expect(screen.getByText(/^Calculated sunset is 15:\d\d\.$/)).toBeOnTheScreen();

        fireEvent.press(screen.getByText('Use calculated times'));
        expect(shownTime('sunset')).toMatch(/^15:/);
        expect(screen.getByText('15 minutes before sunset')).toBeOnTheScreen();
        expect(screen.queryByText('Use calculated times')).toBeNull();
    });

    it('recognises a saved dawn survey', async () => {
        await openExisting({
            startTime: new Date(2099, 5, 21, 3, 0),
            sunsetTime: new Date(2099, 5, 21, 4, 40),
            endTime: new Date(2099, 5, 21, 5, 0),
        });
        expect(screen.getByRole('radio', { name: 'Dawn' })).toBeSelected();
        expect(screen.getByText('20 minutes after sunrise')).toBeOnTheScreen();
    });
});

describe('CreateSurvey site pin', () => {
    const SITE = { latitude: 51.4545, longitude: -2.5879 };
    const mark = (openWith?: string) => markSite(SITE.latitude, SITE.longitude, openWith);
    const postcodeField = () => screen.getByPlaceholderText('Input survey postcode');
    const setPostcode = (value: string) => fireEvent.changeText(postcodeField(), value);
    const save = (label = 'Continue') => fireEvent.press(screen.getByText(label));

    beforeEach(() => recordTermsAccepted());

    const openEdit = async () => {
        setRouteParams({ surveyId: 'survey-1', editing: true });
        const service = createMockService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ survey: buildSurvey({ name: 'Dusk count', postcode: 'BS1 6WS', sitePin: SITE }) })),
        });
        renderWithActiveSurvey(<CreateSurvey />, service);
        await screen.findByText('Site marked');
        return service;
    };

    it("fills a blank postcode in from the pin, and saves both", async () => {
        mockPostcodes({ nearest: 'BS1 6WS' });
        const service = createMockService();
        renderWithService(<CreateSurvey />, service);
        fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');
        await mark();
        await waitFor(() => expect(postcodeField()).toHaveDisplayValue('BS1 6WS'));
        expect(screen.queryByTestId('site-pin-note')).toBeNull();
        save();
        await waitFor(() => expect(service.updateSurvey).toHaveBeenCalledWith(
            'survey-1', expect.objectContaining({ sitePin: SITE, postcode: 'BS1 6WS' }),
        ));
    });

    it("keeps a different typed postcode, and offers the pin's", async () => {
        mockPostcodes({ nearest: 'BS1 6WS' });
        renderWithService(<CreateSurvey />, createMockService());
        setPostcode('BS1 4ST');
        await mark();
        expect(await screen.findByText('The nearest postcode to the pin is BS1 6WS.')).toBeOnTheScreen();
        expect(postcodeField()).toHaveDisplayValue('BS1 4ST');
        fireEvent.press(screen.getByText('Use BS1 6WS'));
        expect(postcodeField()).toHaveDisplayValue('BS1 6WS');
        expect(screen.queryByText(/^Use BS1/)).toBeNull();
    });

    it('credits the source of the postcode it suggests', async () => {
        mockPostcodes({ nearest: 'BS1 6WS' });
        renderWithService(<CreateSurvey />, createMockService());
        await mark();
        fireEvent.press(await screen.findByLabelText('Postcode data credits'));
        expect(screen.getByText(/^Contains Ordnance Survey data/)).toBeOnTheScreen();
    });

    it('leaves the postcode to the admin when the lookup fails', async () => {
        mockPostcodes();
        renderWithService(<CreateSurvey />, createMockService());
        await mark();
        expect(await screen.findByText("Couldn't find the pin's postcode. You can enter it yourself.")).toBeOnTheScreen();
        setPostcode('BS1 6WS');
        expect(screen.queryByTestId('site-pin-note')).toBeNull();
    });

    it("doesn't overwrite a postcode typed while the lookup is running", async () => {
        let answer!: (response: Response) => void;
        mockPostcodes();
        renderWithService(<CreateSurvey />, createMockService());
        fireEvent.press(screen.getByTestId('mark-site'));
        await screen.findByTestId('native-map');
        jest.spyOn(global, 'fetch').mockReturnValue(new Promise((resolve) => { answer = resolve; }));
        await mark();
        expect(screen.getByText('Finding the nearest postcode…')).toBeOnTheScreen();
        setPostcode('BS1 4ST');
        await act(async () => answer(jsonResponse({ result: [{ postcode: 'BS1 6WS' }] })));
        expect(postcodeField()).toHaveDisplayValue('BS1 4ST');
        expect(screen.getByText('Use BS1 6WS')).toBeOnTheScreen();
    });

    it('ignores a postcode that arrives after the pin is removed', async () => {
        let answer!: (response: Response) => void;
        mockPostcodes();
        renderWithService(<CreateSurvey />, createMockService());
        fireEvent.press(screen.getByTestId('mark-site'));
        await screen.findByTestId('native-map');
        jest.spyOn(global, 'fetch').mockReturnValue(new Promise((resolve) => { answer = resolve; }));
        await mark();
        fireEvent.press(screen.getByText('Remove'));
        await act(async () => answer(jsonResponse({ result: [{ postcode: 'BS1 6WS' }] })));
        expect(postcodeField()).toHaveDisplayValue('');
        expect(screen.getByTestId('mark-site')).toBeOnTheScreen();
    });

    it('fills in times from the pin alone, and clears them when it is removed', async () => {
        mockPostcodes();
        renderWithService(<CreateSurvey />, createMockService());
        await mark();
        fireEvent.press(screen.getByRole('radio', { name: 'Dusk' }));
        expect(screen.getByText('Add the date to fill in the times.')).toBeOnTheScreen();
        fireEvent.press(screen.getByTestId('survey-date-input'));
        fireEvent(screen.UNSAFE_getByType(DateTimePicker), 'change', { type: 'set' }, new Date(2099, 5, 21));
        expect(screen.getByText('Calculated for the marked site.')).toBeOnTheScreen();
        const sunset = within(screen.getByTestId('survey-sunset-time-input'));
        expect(sunset.getByText(/^21:\d\d$/)).toBeOnTheScreen();

        fireEvent.press(screen.getByText('Remove'));
        expect(sunset.queryByText(/^21:/)).toBeNull();
    });

    it('changes nothing when the map is cancelled', async () => {
        mockPostcodes({ nearest: 'BS1 6WS' });
        renderWithService(<CreateSurvey />, createMockService());
        fireEvent.press(screen.getByTestId('mark-site'));
        fireEvent.press(await screen.findByText('Cancel'));
        expect(screen.queryByTestId('site-map')).toBeNull();
        expect(screen.queryByText('Site marked')).toBeNull();
        expect(postcodeField()).toHaveDisplayValue('');
    });

    it('keeps a saved pin when the postcode changes, but asks for it to be checked', async () => {
        const service = await openEdit();
        expect(screen.queryByTestId('site-pin-note')).toBeNull();
        setPostcode('BS1 4ST');
        expect(screen.getByText('The postcode has changed. Check the pin is still on the site.')).toBeOnTheScreen();
        save('Save');
        await waitFor(() => expect(service.updateSurvey).toHaveBeenCalledWith(
            'survey-1', expect.objectContaining({ sitePin: SITE, postcode: 'BS1 4ST' }),
        ));
    });

    it('moves or removes a saved pin', async () => {
        mockPostcodes({ nearest: 'BS1 6WS' });
        const service = await openEdit();
        await markSite(51.46, -2.59, 'change-site-pin');
        save('Save');
        await waitFor(() => expect(service.updateSurvey).toHaveBeenLastCalledWith(
            'survey-1', expect.objectContaining({ sitePin: { latitude: 51.46, longitude: -2.59 } }),
        ));
        fireEvent.press(screen.getByText('Remove'));
        save('Save');
        await waitFor(() => expect(service.updateSurvey).toHaveBeenLastCalledWith('survey-1', expect.objectContaining({ sitePin: null })));
    });

    it('never logs where the site is', async () => {
        mockPostcodes({ nearest: 'BS1 6WS' });
        const service = await openEdit();
        service.updateSurvey.mockResolvedValue(buildSurvey({ sitePin: SITE }));
        (console.log as jest.Mock).mockClear();
        save('Save');
        await waitFor(() => expect(mockPopTo).toHaveBeenCalled());
        expect(JSON.stringify((console.log as jest.Mock).mock.calls)).not.toContain(String(SITE.latitude));
    });
});

describe('CreateSurvey terms', () => {
    beforeEach(async () => {
        await AsyncStorage.clear();
        setRouteParams({});
    });

    const fillIn = () => {
        fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), 'Dusk count');
    };

    it('asks a new admin to agree to the terms before the survey is created', async () => {
        const service = createMockService();
        renderWithService(<CreateSurvey />, service);
        fillIn();
        const box = await screen.findByLabelText('I agree to the terms');
        fireEvent.press(screen.getByText('Continue'));
        expect(await screen.findByText('Agree to the terms to create a survey')).toBeOnTheScreen();
        expect(service.createSurvey).not.toHaveBeenCalled();

        fireEvent.press(box);
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(service.createSurvey).toHaveBeenCalled());
        await waitFor(async () => expect(await hasAcceptedTerms()).toBe(true));
    });

    it("doesn't ask again once these terms are agreed", async () => {
        await recordTermsAccepted();
        const service = createMockService();
        renderWithService(<CreateSurvey />, service);
        fillIn();
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(service.createSurvey).toHaveBeenCalled());
        expect(screen.queryByLabelText('I agree to the terms')).toBeNull();
    });
});

describe('CreateSurvey for another visit', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const pin = { latitude: 51.5, longitude: -0.14 };
    const source = buildSurvey({ sitePin: pin });
    const added = buildSurvey({ id: 'visit-2', projectId: 'project-1' });
    const visitService = (survey = source) => createMockService({
        subscribeSurveyContext: mockSubscribeContext(buildContext({ survey })),
        addVisit: jest.fn().mockResolvedValue({ survey: added, boundaryCopied: true }),
        getSurvey: jest.fn().mockResolvedValue({ ...survey, projectId: 'project-1' }),
    });

    beforeEach(async () => {
        setRouteParams({ visitOf: 'survey-1' });
        await recordTermsAccepted();
    });

    it('fills in the site, leaves the times blank, and creates nothing until Continue', async () => {
        const service = visitService();
        renderWithActiveSurvey(<CreateSurvey />, service);
        expect(await screen.findByDisplayValue('Dusk count')).toBeOnTheScreen();
        expect(screen.getByDisplayValue('SW1A 1AA')).toBeOnTheScreen();
        expect(screen.getByText('Site marked')).toBeOnTheScreen();
        expect(screen.queryByText('13/07/2026')).toBeNull();
        expect(screen.queryByText('20:00')).toBeNull();
        expect(screen.getByText(/This visit will be deleted on/)).toBeOnTheScreen();
        expect(screen.queryByTestId('visit-deletion-warning')).toBeNull();
        expect(service.addVisit).not.toHaveBeenCalled();
    });

    it('adds the visit once, then updates it, and lists it with the earlier one', async () => {
        await recordRecentSurvey(source, 'admin');
        const service = visitService();
        renderWithActiveSurvey(<CreateSurvey />, service);
        fireEvent.press(await screen.findByText('Continue'));

        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('SaveAdminCodeScreen', { surveyId: 'visit-2', visit: { boundaryCopied: true } }));
        expect(service.addVisit).toHaveBeenCalledWith('survey-1', expect.objectContaining({ name: 'Dusk count', sitePin: pin, date: null }));
        expect(service.createSurvey).not.toHaveBeenCalled();
        await waitFor(async () => expect((await loadRecentSurveys()).map((e) => e.projectId)).toEqual(['project-1', 'project-1']));

        service.updateSurvey.mockResolvedValue(added);
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(service.updateSurvey).toHaveBeenCalledWith('visit-2', expect.anything()));
        expect(service.addVisit).toHaveBeenCalledTimes(1);
    });

    it('warns when the deletion date is within 30 days', async () => {
        renderWithActiveSurvey(<CreateSurvey />, visitService({ ...source, expiresAt: new Date(Date.now() + 10.5 * DAY) }));
        expect(await screen.findByTestId('visit-deletion-warning')).toHaveTextContent(/10 days away/);
    });

    it('warns when the visit date is on or after the deletion date', async () => {
        renderWithActiveSurvey(<CreateSurvey />, visitService({ ...source, expiresAt: new Date(Date.now() + 60 * DAY) }));
        fireEvent.press(await screen.findByTestId('survey-date-input'));
        const picker = screen.UNSAFE_getByType(DateTimePicker);
        act(() => picker.props.onChange({ type: 'set' }, new Date(Date.now() + 90 * DAY)));
        expect(screen.getByTestId('visit-deletion-warning')).toHaveTextContent(/on or after the deletion date/);
    });

    it.each([
        [new ValidationError("This survey's deletion date has passed"), /deletion date has passed\./],
        [new Error('boom'), /Please try again/],
    ])('says so when the visit is refused', async (error, message) => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        const service = visitService();
        service.addVisit.mockRejectedValue(error);
        renderWithActiveSurvey(<CreateSurvey />, service);
        fireEvent.press(await screen.findByText('Continue'));
        expect(await screen.findByText(message)).toBeOnTheScreen();
        fireEvent.press(screen.getByText('OK'));
        expect(mockNavigate).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });
});
