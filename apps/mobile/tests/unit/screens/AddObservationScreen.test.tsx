jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

jest.mock('@react-native-community/datetimepicker', () => {
    const React = require('react');
    const { View } = require('react-native');
    return {
        __esModule: true,
        default: (props: Record<string, unknown>) =>
            React.createElement(View, { testID: 'time-picker', ...props }),
    };
});

jest.mock('@components/BottomSheets/AddFlightPathBottomSheet', () => {
    const React = require('react');
    const { Text, TouchableOpacity } = require('react-native');
    const AddFlightPathBottomSheet = React.forwardRef(
        (
            props: {
                surface: string;
                options: { letter: string; key: string; paths: unknown[] }[];
                initialKey: string | null;
                initialPaths: unknown[];
                onCommit: (paths: unknown[]) => void;
            },
            ref: React.Ref<unknown>,
        ) => {
            React.useImperativeHandle(ref, () => ({
                present: jest.fn(),
                dismiss: jest.fn(),
            }));
            return (
                <>
                    <TouchableOpacity
                        accessibilityLabel={`commit-${props.surface}`}
                        onPress={() => props.onCommit([{ id: `new-${props.surface}`, surface: props.surface, points: [] }])}
                    >
                        <Text>flight-path-sheet</Text>
                    </TouchableOpacity>
                    {props.options.map((option) => (
                        <TouchableOpacity
                            key={option.letter}
                            accessibilityLabel={`reuse-${props.surface}-${option.letter}`}
                            onPress={() => props.onCommit(option.paths)}
                        />
                    ))}
                    <Text>{`options:${props.options.map((o) => o.letter).join(',')}`}</Text>
                    <Text>{`selected:${props.initialKey ?? 'none'}`}</Text>
                    <Text>{`drawn:${props.initialPaths.length}`}</Text>
                </>
            );
        },
    );
    return { AddFlightPathBottomSheet };
});

import { act, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { AddObservationScreen } from '@screens/Surveyor/AddObservationScreen';
import {
    createContextSubscription,
    createMockService,
    mockSubscribeContext,
    renderWithActiveSurvey,
    type MockSurveyService,
} from '../../helpers/testUtils';
import { buildContext, buildObservation } from '../../helpers/factories';
import {
    mockNavigate,
    resetNavigationMock,
    setRouteParams,
} from '../../helpers/reactNavigationMock';

const observation = buildObservation({
    id: 'obs-1',
    species: 'Noctule',
    seenCount: 2,
    heardCount: 1,
    emergence: false,
    flightPaths: [
        { id: 'fp-1', surface: 'boundary', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], data: {} },
    ],
});

type Mocks = {
    updateObservation?: jest.Mock;
    removeObservation?: jest.Mock;
    getBoundaryImage?: jest.Mock;
    getLocationImage?: jest.Mock;
    subscribeSurveyContext?: MockSurveyService['subscribeSurveyContext'];
};

const buildService = (mocks: Mocks = {}) => {
    const service = createMockService({
        subscribeSurveyContext:
            mocks.subscribeSurveyContext ??
            mockSubscribeContext(buildContext({ observations: [observation] })),
        getBoundaryImage:
            mocks.getBoundaryImage ??
            jest.fn().mockResolvedValue({ status: 'ready', url: 'boundary.jpg' }),
    });
    (service as unknown as { getLocationImage: jest.Mock }).getLocationImage =
        mocks.getLocationImage ??
        jest.fn().mockResolvedValue({ status: 'ready', url: 'front.jpg' });
    (service as unknown as { updateObservation: jest.Mock }).updateObservation =
        mocks.updateObservation ?? jest.fn().mockResolvedValue(observation);
    (service as unknown as { removeObservation: jest.Mock }).removeObservation =
        mocks.removeObservation ?? jest.fn().mockResolvedValue(observation);
    return service;
};

beforeEach(() => {
    resetNavigationMock();
    setRouteParams({
        surveyId: 'survey-1',
        surveyorId: 'surveyor-1',
        locationId: 'location-1',
        observationId: 'obs-1',
    });
});

describe('AddObservationScreen', () => {
    it('loads and displays the observation details', async () => {
        renderWithActiveSurvey(<AddObservationScreen />, buildService());
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());
        expect(screen.getByText('First seen time')).toBeOnTheScreen();
        expect(screen.getByText('Last seen time')).toBeOnTheScreen();
    });

    it('toggles the emergence radio option', async () => {
        renderWithActiveSurvey(<AddObservationScreen />, buildService());
        await waitFor(() => expect(screen.getByTestId('emergence-Yes')).toBeOnTheScreen());
        expect(screen.getByTestId('emergence-No').props.accessibilityState.selected).toBe(true);

        fireEvent.press(screen.getByTestId('emergence-Yes'));
        expect(screen.getByTestId('emergence-Yes').props.accessibilityState.selected).toBe(true);
    });

    it('seeds the edit buffers from context and keeps in-progress edits on re-emit', async () => {
        const sub = createContextSubscription(buildContext({ observations: [observation] }));
        renderWithActiveSurvey(
            <AddObservationScreen />,
            buildService({ subscribeSurveyContext: sub.subscribe }),
        );
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());
        // Seeded from context.
        expect(screen.getByDisplayValue('a nice bat')).toBeOnTheScreen();

        // Edit the notes buffer, then let the context re-emit different notes.
        fireEvent.changeText(screen.getByDisplayValue('a nice bat'), 'my edit');
        sub.emit(
            buildContext({ observations: [buildObservation({ id: 'obs-1', notes: 'server notes' })] }),
        );
        // The in-progress edit is preserved, not clobbered by the re-emit.
        expect(screen.getByDisplayValue('my edit')).toBeOnTheScreen();
    });

    it('saves the observation with the current values and navigates back', async () => {
        const updateObservation = jest.fn().mockResolvedValue(observation);
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ updateObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        fireEvent.press(screen.getByTestId('emergence-Yes'));
        fireEvent.press(screen.getByText('Save Observation'));

        await waitFor(() =>
            expect(updateObservation).toHaveBeenCalledWith(
                'survey-1', 'obs-1',
                expect.objectContaining({ emergence: true, seenCount: 2, heardCount: 1 }),
            ),
        );
        expect(mockNavigate).toHaveBeenCalledWith('SurveyScreen', {
            surveyId: 'survey-1',
            locationId: 'location-1',
            surveyorId: 'surveyor-1',
        });
    });

    it('shows the save in progress and ignores a second press until it lands', async () => {
        let resolveUpdate: (value: unknown) => void = () => { };
        const updateObservation = jest.fn(
            () => new Promise((resolve) => {
                resolveUpdate = resolve;
            }),
        );
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ updateObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        fireEvent.press(screen.getByText('Save Observation'));
        fireEvent.press(screen.getByText('Save Observation'));

        await waitFor(() => expect(updateObservation).toHaveBeenCalledTimes(1));
        expect(screen.getByRole('button', { name: 'Save Observation' })).toBeBusy();
        expect(screen.getByRole('button', { name: 'Delete Observation' })).toBeDisabled();
        resolveUpdate(observation);
        await waitFor(() =>
            expect(mockNavigate).toHaveBeenCalledWith('SurveyScreen', {
                surveyId: 'survey-1',
                locationId: 'location-1',
                surveyorId: 'surveyor-1',
            }),
        );
    });

    it('deletes the observation after confirming and navigates back', async () => {
        const removeObservation = jest.fn().mockResolvedValue(observation);
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ removeObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        fireEvent.press(screen.getByText('Delete Observation'));
        expect(screen.getByText('Delete observation?')).toBeOnTheScreen();
        expect(removeObservation).not.toHaveBeenCalled();
        fireEvent.press(screen.getByText('Delete'));

        await waitFor(() => expect(removeObservation).toHaveBeenCalledWith('survey-1', 'obs-1'));
        expect(mockNavigate).toHaveBeenCalledWith('SurveyScreen', {
            surveyId: 'survey-1',
            locationId: 'location-1',
            surveyorId: 'surveyor-1',
        });
    });

    it('keeps the observation when deletion is cancelled', async () => {
        const removeObservation = jest.fn();
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ removeObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        fireEvent.press(screen.getByText('Delete Observation'));
        fireEvent.press(screen.getByText('Cancel'));

        await waitFor(() => expect(screen.queryByText('Delete observation?')).not.toBeOnTheScreen());
        expect(removeObservation).not.toHaveBeenCalled();
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('increments the seen count, bumping the last seen time', async () => {
        renderWithActiveSurvey(<AddObservationScreen />, buildService());
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());
        fireEvent.press(screen.getByLabelText('Increase seen count'));
        expect(screen.getByText('3')).toBeOnTheScreen();
    });

    it('shows the delete in progress and ignores further presses until it lands', async () => {
        let resolveDelete: (value: unknown) => void = () => { };
        const removeObservation = jest.fn(
            () => new Promise((resolve) => {
                resolveDelete = resolve;
            }),
        );
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ removeObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        fireEvent.press(screen.getByText('Delete Observation'));
        fireEvent.press(screen.getByText('Delete'));

        expect(screen.getByRole('button', { name: 'Delete Observation' })).toBeBusy();
        expect(screen.getByRole('button', { name: 'Save Observation' })).toBeDisabled();
        fireEvent.press(screen.getByText('Delete Observation'));
        expect(screen.queryByText('Delete')).not.toBeOnTheScreen();

        await waitFor(() => expect(removeObservation).toHaveBeenCalledTimes(1));
        resolveDelete(observation);
        await waitFor(() =>
            expect(mockNavigate).toHaveBeenCalledWith('SurveyScreen', {
                surveyId: 'survey-1',
                locationId: 'location-1',
                surveyorId: 'surveyor-1',
            }),
        );
    });

    it('increments the heard count', async () => {
        renderWithActiveSurvey(<AddObservationScreen />, buildService());
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());
        fireEvent.press(screen.getByLabelText('Increase heard count'));
        expect(screen.getAllByText('2').length).toBeGreaterThanOrEqual(2);
    });

    it('opens the flight path sheet and commits a boundary path', async () => {
        renderWithActiveSurvey(<AddObservationScreen />, buildService());
        await waitFor(() => expect(screen.getByText('Edit overhead flight path A')).toBeOnTheScreen());
        fireEvent.press(screen.getByText('Edit overhead flight path A'));
        await waitFor(() => expect(screen.getByText('flight-path-sheet')).toBeOnTheScreen());
        fireEvent.press(screen.getByLabelText('commit-boundary'));
    });

    it('re-presents the sheet when the same surface is opened again', async () => {
        renderWithActiveSurvey(<AddObservationScreen />, buildService());
        await waitFor(() => expect(screen.getByText('Edit overhead flight path A')).toBeOnTheScreen());
        fireEvent.press(screen.getByText('Edit overhead flight path A'));
        await waitFor(() => expect(screen.getByText('flight-path-sheet')).toBeOnTheScreen());
        // Second press hits the "already mounted" branch and presents directly.
        fireEvent.press(screen.getByText('Edit overhead flight path A'));
        expect(screen.getByText('flight-path-sheet')).toBeOnTheScreen();
    });

    it('opens the flight path sheet for the front view surface', async () => {
        renderWithActiveSurvey(<AddObservationScreen />, buildService());
        await waitFor(() => expect(screen.getByText('Add front-view flight path')).toBeOnTheScreen());
        fireEvent.press(screen.getByText('Add front-view flight path'));
        await waitFor(() => expect(screen.getByLabelText('commit-frontView')).toBeOnTheScreen());
    });

    it('shows the edit and add labels based on existing flight paths per surface', async () => {
        const frontViewObservation = buildObservation({
            id: 'obs-1',
            species: 'Noctule',
            flightPaths: [
                { id: 'fp-2', surface: 'frontView', points: [{ x: 0, y: 0 }], data: {} },
            ],
        });
        const service = buildService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({ observations: [frontViewObservation] }),
            ),
        });
        renderWithActiveSurvey(<AddObservationScreen />, service);
        await waitFor(() => expect(screen.getByText('Add overhead flight path')).toBeOnTheScreen());
        expect(screen.getByText('Edit front-view flight path A')).toBeOnTheScreen();
    });

    describe('reusing an existing flight path', () => {
        const boundaryPath = (id: string) =>
            ({ id, surface: 'boundary' as const, points: [{ x: 0, y: 0 }], data: {} });
        const frontPath = (id: string) =>
            ({ id, surface: 'frontView' as const, points: [{ x: 0, y: 0 }], data: {} });
        const others = [
            buildObservation({ id: 'obs-2', flightPaths: [boundaryPath('fp-2'), frontPath('fp-2f')] }),
            buildObservation({ id: 'obs-3', surveyorId: 'surveyor-2', flightPaths: [boundaryPath('fp-3')] }),
            buildObservation({ id: 'obs-4', locationId: 'location-2', flightPaths: [frontPath('fp-4f')] }),
        ];
        const serviceWith = (current = observation, updateObservation?: jest.Mock) => buildService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({ observations: [current, ...others] }),
            ),
            updateObservation,
        });
        const openOverhead = async (letter = 'A') => {
            await waitFor(() => expect(screen.getByText(`Edit overhead flight path ${letter}`)).toBeOnTheScreen());
            fireEvent.press(screen.getByText(`Edit overhead flight path ${letter}`));
            await waitFor(() => expect(screen.getByText('flight-path-sheet')).toBeOnTheScreen());
        };
        const savedFlightPaths = async (updateObservation: jest.Mock) => {
            fireEvent.press(screen.getByText('Save Observation'));
            await waitFor(() => expect(updateObservation).toHaveBeenCalled());
            return updateObservation.mock.calls[0][2].flightPaths;
        };

        it('lists every path this surveyor drew and preselects its own saved path without reopening it for drawing', async () => {
            renderWithActiveSurvey(<AddObservationScreen />, serviceWith());
            await openOverhead();
            expect(screen.getByText('options:A,B')).toBeOnTheScreen();
            expect(screen.getByText('selected:legacy:obs-1:boundary')).toBeOnTheScreen();
            expect(screen.getByText('drawn:0')).toBeOnTheScreen();
        });

        it('keeps its own path, now carrying its key and letter, when it stays selected', async () => {
            const updateObservation = jest.fn().mockResolvedValue(observation);
            renderWithActiveSurvey(<AddObservationScreen />, serviceWith(observation, updateObservation));
            await openOverhead();
            fireEvent.press(screen.getByLabelText('reuse-boundary-A'));

            expect(await savedFlightPaths(updateObservation)).toEqual([
                { ...observation.flightPaths[0], pathKey: 'legacy:obs-1:boundary', label: 'A' },
            ]);
        });

        it('saves its own copy of another path, leaving that observation alone', async () => {
            const updateObservation = jest.fn().mockResolvedValue(observation);
            renderWithActiveSurvey(<AddObservationScreen />, serviceWith(observation, updateObservation));
            await openOverhead();
            fireEvent.press(screen.getByLabelText('reuse-boundary-B'));

            expect(screen.getByText('Edit overhead flight path B')).toBeOnTheScreen();
            expect(await savedFlightPaths(updateObservation)).toEqual([
                { ...boundaryPath('fp-2'), pathKey: 'legacy:obs-2:boundary', label: 'B' },
            ]);
            expect(updateObservation).toHaveBeenCalledTimes(1);
            expect(updateObservation.mock.calls[0].slice(0, 2)).toEqual(["survey-1", "obs-1"]);
        });

        it('stamps a newly drawn path with its own key and the next letter', async () => {
            const updateObservation = jest.fn().mockResolvedValue(observation);
            renderWithActiveSurvey(<AddObservationScreen />, serviceWith(observation, updateObservation));
            await openOverhead();
            fireEvent.press(screen.getByLabelText('commit-boundary'));

            expect(screen.getByText('Edit overhead flight path C')).toBeOnTheScreen();
            expect(screen.getByText('selected:none')).toBeOnTheScreen();
            expect(screen.getByText('drawn:1')).toBeOnTheScreen();
            expect(await savedFlightPaths(updateObservation)).toEqual([
                { id: 'new-boundary', surface: 'boundary', points: [], pathKey: 'new-boundary', label: 'C' },
            ]);
        });

        it('shows the stored letter of a path it holds a copy of', async () => {
            const copy = buildObservation({
                id: 'obs-1',
                flightPaths: [{ ...boundaryPath('fp-2'), pathKey: 'legacy:obs-2:boundary', label: 'B' }],
            });
            renderWithActiveSurvey(<AddObservationScreen />, serviceWith(copy));
            await openOverhead('B');
            expect(screen.getByText('options:B')).toBeOnTheScreen();
            expect(screen.getByText('selected:legacy:obs-2:boundary')).toBeOnTheScreen();
        });

        it('offers only front-view paths from this location', async () => {
            renderWithActiveSurvey(<AddObservationScreen />, serviceWith());
            await waitFor(() => expect(screen.getByText('Add front-view flight path')).toBeOnTheScreen());
            fireEvent.press(screen.getByText('Add front-view flight path'));
            await waitFor(() => expect(screen.getByText('options:A')).toBeOnTheScreen());
        });
    });

    it('shows a placeholder until the flight path images have loaded', async () => {
        let resolveBoundary: (value: unknown) => void = () => { };
        const service = buildService({
            getBoundaryImage: jest.fn(() => new Promise((resolve) => { resolveBoundary = resolve; })),
        });
        renderWithActiveSurvey(<AddObservationScreen />, service);

        expect(screen.getByRole('progressbar', { name: 'Loading flight path images' })).toBeBusy();
        await act(async () => resolveBoundary({ status: 'ready', url: 'file://boundary.png' }));
        expect(screen.queryByRole('progressbar', { name: 'Loading flight path images' })).not.toBeOnTheScreen();
    });

    it('does not render flight path previews when images are not ready', async () => {
        const service = buildService({
            getBoundaryImage: jest.fn().mockResolvedValue({ status: 'pending' }),
            getLocationImage: jest.fn().mockResolvedValue({ status: 'pending' }),
        });
        renderWithActiveSurvey(<AddObservationScreen />, service);
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());
        expect(screen.queryByText('Add overhead flight path')).toBeNull();
        expect(screen.queryByText('Add front-view flight path')).toBeNull();
    });

    it('saves null fields when the observation has no recorded details', async () => {
        const bareObservation = buildObservation({
            id: 'obs-1',
            species: 'Noctule',
            firstSeenAt: null,
            lastSeenAt: null,
            frequency: null,
            direction: null,
            notes: null,
            emergence: false,
            flightPaths: [],
        });
        const updateObservation = jest.fn().mockResolvedValue(bareObservation);
        const service = buildService({
            subscribeSurveyContext: mockSubscribeContext(
                buildContext({ observations: [bareObservation] }),
            ),
            updateObservation,
        });

        renderWithActiveSurvey(<AddObservationScreen />, service);
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        fireEvent.press(screen.getByText('Save Observation'));

        await waitFor(() =>
            expect(updateObservation).toHaveBeenCalledWith(
                'survey-1', 'obs-1',
                expect.objectContaining({
                    frequency: null,
                    direction: null,
                    notes: null,
                }),
            ),
        );
    });

    it('blocks saving an invalid frequency and shows the error after editing', async () => {
        const updateObservation = jest.fn().mockResolvedValue(observation);
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ updateObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        const frequencyInput = screen.getByPlaceholderText('Add reading');
        fireEvent.changeText(frequencyInput, 'loud');
        fireEvent(frequencyInput, 'endEditing');

        expect(screen.getByText('Enter a number')).toBeOnTheScreen();
        expect(screen.getByText('kHz')).toBeOnTheScreen();
        expect(screen.getByLabelText('Save Observation')).toBeDisabled();
        fireEvent.press(screen.getByText('Save Observation'));
        expect(updateObservation).not.toHaveBeenCalled();

        fireEvent.changeText(frequencyInput, ' 45.5 ');
        fireEvent.press(screen.getByText('Save Observation'));
        await waitFor(() =>
            expect(updateObservation).toHaveBeenCalledWith(
                'survey-1', 'obs-1',
                expect.objectContaining({ frequency: '45.5' }),
            ),
        );
    });

    it('blocks saving when the last seen time is before the first seen time', async () => {
        const updateObservation = jest.fn().mockResolvedValue(observation);
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ updateObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        fireEvent.press(screen.getAllByText('Edit')[0]);
        fireEvent(screen.getByTestId('time-picker'), 'onChange', { type: 'set' }, new Date(2026, 6, 13, 21, 0));
        expect(screen.queryByText("Last seen time can't be before the first seen time")).toBeNull();

        fireEvent.press(screen.getByText('Save Observation'));

        expect(screen.getByText("Last seen time can't be before the first seen time")).toBeOnTheScreen();
        expect(updateObservation).not.toHaveBeenCalled();
    });

    it('saves a last seen time just after midnight as the next day', async () => {
        const updateObservation = jest.fn().mockResolvedValue(observation);
        const lateObservation = { ...observation, firstSeenAt: new Date(2026, 6, 13, 23, 55), lastSeenAt: new Date(2026, 6, 13, 23, 55) };
        renderWithActiveSurvey(<AddObservationScreen />, buildService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ observations: [lateObservation] })),
            updateObservation,
        }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());

        // The time-only picker keeps the first sighting's date.
        fireEvent.press(screen.getAllByText('Edit')[1]);
        fireEvent(screen.getByTestId('time-picker'), 'onChange', { type: 'set' }, new Date(2026, 6, 13, 0, 5));
        fireEvent.press(screen.getByText('Save Observation'));

        await waitFor(() =>
            expect(updateObservation).toHaveBeenCalledWith(
                'survey-1', 'obs-1',
                expect.objectContaining({
                    firstSeenAt: new Date(2026, 6, 13, 23, 55),
                    lastSeenAt: new Date(2026, 6, 14, 0, 5),
                }),
            ),
        );
        expect(screen.queryByText("Last seen time can't be before the first seen time")).toBeNull();
    });

    it('saves blank optional text as null', async () => {
        const updateObservation = jest.fn().mockResolvedValue(observation);
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ updateObservation }));
        await waitFor(() => expect(screen.getByDisplayValue('a nice bat')).toBeOnTheScreen());

        fireEvent.changeText(screen.getByDisplayValue('a nice bat'), '   ');
        fireEvent.press(screen.getByText('Save Observation'));
        await waitFor(() =>
            expect(updateObservation).toHaveBeenCalledWith(
                'survey-1', 'obs-1',
                expect.objectContaining({ notes: null }),
            ),
        );
    });

    it('renders defaults when the observation cannot be found', async () => {
        const service = buildService({
            subscribeSurveyContext: mockSubscribeContext(buildContext({ observations: [] })),
        });

        renderWithActiveSurvey(<AddObservationScreen />, service);
        await waitFor(() => expect(screen.getByText('Unknown Species')).toBeOnTheScreen());
    });

    it('logs an error when loading the observation media fails', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        const service = buildService({
            getBoundaryImage: jest.fn().mockRejectedValue(new Error('load failed')),
        });
        renderWithActiveSurvey(<AddObservationScreen />, service);
        await waitFor(() =>
            expect(errorSpy).toHaveBeenCalledWith(
                'Error loading observation media',
                expect.any(Error),
            ),
        );
        errorSpy.mockRestore();
    });

    it('logs an error when saving fails', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        const updateObservation = jest.fn().mockRejectedValue(new Error('save failed'));
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ updateObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());
        fireEvent.press(screen.getByText('Save Observation'));
        await waitFor(() =>
            expect(errorSpy).toHaveBeenCalledWith(
                'Error updating observation: ',
                'obs-1',
                expect.any(Error),
            ),
        );
        errorSpy.mockRestore();
    });

    it('logs an error when deleting fails', async () => {
        const logSpy = jest.spyOn(console, 'log').mockImplementation(() => { });
        const removeObservation = jest.fn().mockRejectedValue(new Error('delete failed'));
        renderWithActiveSurvey(<AddObservationScreen />, buildService({ removeObservation }));
        await waitFor(() => expect(screen.getByText('Noctule')).toBeOnTheScreen());
        fireEvent.press(screen.getByText('Delete Observation'));
        fireEvent.press(screen.getByText('Delete'));
        await waitFor(() =>
            expect(logSpy).toHaveBeenCalledWith(
                'Error deleting observation: ',
                'obs-1',
                expect.any(Error),
            ),
        );
        logSpy.mockRestore();
    });
});
