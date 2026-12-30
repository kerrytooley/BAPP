jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

import { act, screen, fireEvent, waitFor, within } from '@testing-library/react-native';
import { SelectSpeciesPage } from '@screens/Surveyor/SelectSpeciesScreen';
import { createMockService, deferred, mockSubscribeContext, renderWithActiveSurvey } from '../../helpers/testUtils';
import { buildContext, buildObservation } from '../../helpers/factories';
import { mockNavigate, resetNavigationMock, setRouteParams } from '../../helpers/reactNavigationMock';

const addObservation = jest.fn().mockResolvedValue({});

const serviceWithObservations = (observations = [] as ReturnType<typeof buildObservation>[]) => {
    const service = createMockService({ subscribeSurveyContext: mockSubscribeContext(buildContext({ observations })) });
    (service as unknown as { addObservation: jest.Mock }).addObservation =
        addObservation;
    return service;
};

beforeEach(() => {
    resetNavigationMock();
    addObservation.mockClear();
    setRouteParams({
        surveyId: 'survey-1',
        locationId: 'location-1',
        surveyorId: 'surveyor-1',
    });
});

describe('SelectSpeciesScreen', () => {
    it('records an observation for the tapped species', async () => {
        renderWithActiveSurvey(<SelectSpeciesPage />, serviceWithObservations());
        fireEvent.press(screen.getByLabelText('Alcathoe'));
        await waitFor(() =>
            expect(addObservation).toHaveBeenCalledWith(
                expect.objectContaining({
                    surveyId: 'survey-1',
                    locationId: 'location-1',
                    surveyorId: 'surveyor-1',
                    species: 'Alcathoe',
                }),
            ),
        );
    });

    it('shows the bat being added and ignores further taps until it is saved', async () => {
        const added = deferred<{ id: string }>();
        addObservation.mockReturnValueOnce(added.promise);
        renderWithActiveSurvey(<SelectSpeciesPage />, serviceWithObservations());

        fireEvent.press(screen.getByLabelText('Alcathoe'));

        expect(await screen.findByRole('progressbar', { name: 'Adding bat…' })).toBeOnTheScreen();
        expect(screen.getByLabelText('Unknown')).toBeDisabled();
        fireEvent.press(screen.getByLabelText('Alcathoe'));
        expect(addObservation).toHaveBeenCalledTimes(1);

        await act(async () => added.resolve({ id: 'observation-1' }));
        expect(mockNavigate).toHaveBeenCalledWith('AddObservationScreen', expect.objectContaining({ observationId: 'observation-1' }));
    });

    it('records an unknown species', async () => {
        renderWithActiveSurvey(<SelectSpeciesPage />, serviceWithObservations());
        fireEvent.press(screen.getByText('Unknown'));
        await waitFor(() =>
            expect(addObservation).toHaveBeenCalledWith(
                expect.objectContaining({ species: 'Unknown' }),
            ),
        );
    });

    it('logs an error when creating the observation fails', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        addObservation.mockRejectedValueOnce(new Error('create failed'));
        renderWithActiveSurvey(<SelectSpeciesPage />, serviceWithObservations());
        fireEvent.press(screen.getByText('Unknown'));
        await waitFor(() =>
            expect(errorSpy).toHaveBeenCalledWith(
                'Error creating observation',
                expect.any(Error),
            ),
        );
        errorSpy.mockRestore();
    });

    it('hides Recently used until the surveyor has recorded a bat here', () => {
        renderWithActiveSurvey(<SelectSpeciesPage />, serviceWithObservations());
        expect(screen.queryByText('Recently used')).toBeNull();
    });

    it("shows the surveyor's species at this location, most recently seen first", () => {
        const seenAt = (minute: number) => new Date(2026, 6, 13, 21, minute);
        renderWithActiveSurvey(<SelectSpeciesPage />, serviceWithObservations([
            buildObservation({ id: 'o1', species: 'Noctule', lastSeenAt: seenAt(10) }),
            buildObservation({ id: 'o2', species: 'Serotine', lastSeenAt: seenAt(20) }),
            buildObservation({ id: 'o3', species: 'Barbastelle', surveyorId: 'surveyor-2', lastSeenAt: seenAt(30) }),
            buildObservation({ id: 'o4', species: 'Alcathoe', locationId: 'location-2', lastSeenAt: seenAt(40) }),
        ]));
        const picks = within(screen.getByTestId('recently-used'))
            .getAllByRole('button')
            .map((button) => button.props.accessibilityLabel)
            .filter((label) => label !== 'Bat Info');
        expect(picks).toEqual(['Serotine', 'Noctule']);
    });

    it('records an observation when a recent species is tapped', async () => {
        renderWithActiveSurvey(<SelectSpeciesPage />, serviceWithObservations([buildObservation({ species: 'Noctule' })]));
        fireEvent.press(screen.getByTestId('Recently used Noctule'));
        await waitFor(() =>
            expect(addObservation).toHaveBeenCalledWith(expect.objectContaining({ species: 'Noctule' })),
        );
    });
});
