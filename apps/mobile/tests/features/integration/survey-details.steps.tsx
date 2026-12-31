jest.mock('@react-navigation/native', () =>
  require('../../helpers/reactNavigationMock'),
);

import { loadFeature, defineFeature } from 'jest-cucumber';
import DateTimePicker from '@react-native-community/datetimepicker';
import { screen, fireEvent, waitFor } from '@testing-library/react-native';
import { CreateSurvey } from '@screens/Admin/CreateSurvey';
import { recordTermsAccepted } from '@services/legal';
import {
  createMockService,
  renderWithActiveSurvey,
  type MockSurveyService,
} from '../../helpers/testUtils';
import { markSite, mockPostcodes } from '../../helpers/sitePin';
import {
  mockNavigate,
  resetNavigationMock,
  setRouteParams,
} from '../../helpers/reactNavigationMock';

const feature = loadFeature('./tests/features/integration/survey-details.feature');

defineFeature(feature, (test) => {
  let service: MockSurveyService;

  beforeEach(async () => {
    // A returning admin: the terms were accepted on an earlier survey.
    await recordTermsAccepted();
    resetNavigationMock();
    setRouteParams({ surveyId: 'survey-1' });
    service = createMockService();
  });

  const openCreateSurvey = (given: (text: string, fn: () => void) => void) => {
    given('the create survey screen is open', () => {
      renderWithActiveSurvey(<CreateSurvey />, service, undefined);
    });
  };

  test('Admin provides a name and postcode', ({ given, when, and, then }) => {
    openCreateSurvey(given);

    when(/^the admin enters the survey name "(.*)"$/, (name: string) => {
      fireEvent.changeText(
        screen.getByPlaceholderText('Input survey name'),
        name,
      );
    });

    and(/^the admin enters the postcode "(.*)"$/, (postcode: string) => {
      fireEvent.changeText(
        screen.getByPlaceholderText('Input survey postcode'),
        postcode,
      );
    });

    and('the admin continues', () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    then(
      /^the survey details are saved with name "(.*)" and postcode "(.*)"$/,
      async (name: string, postcode: string) => {
        await waitFor(() =>
          expect(service.updateSurvey).toHaveBeenCalledWith(
            'survey-1',
            expect.objectContaining({ name, postcode }),
          ),
        );
      },
    );

    and('the admin is taken to save their admin code', () => {
      expect(mockNavigate).toHaveBeenCalledWith('SaveAdminCodeScreen', {
        surveyId: 'survey-1',
      });
    });
  });

  test('Admin is blocked by a failing save', ({ given, and, when, then }) => {
    openCreateSurvey(given);

    and('saving the survey will fail', () => {
      service.updateSurvey.mockRejectedValue(new Error('save failed'));
      jest.spyOn(console, 'error').mockImplementation(() => { });
    });

    when(/^the admin enters the survey name "(.*)"$/, (name: string) => {
      fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), name);
    });

    and('the admin continues', () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    then('the admin stays on the create survey screen', async () => {
      await waitFor(() => expect(service.updateSurvey).toHaveBeenCalled());
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });

  test('Admin cannot continue without a survey name', ({ given, when, and, then }) => {
    openCreateSurvey(given);

    when(/^the admin enters the postcode "(.*)"$/, (postcode: string) => {
      fireEvent.changeText(screen.getByPlaceholderText('Input survey postcode'), postcode);
    });

    and('the admin continues', () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    then('nothing is saved and the admin stays on the create survey screen', () => {
      expect(service.createSurvey).not.toHaveBeenCalled();
      expect(service.updateSurvey).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });

  test('Admin fills in the times for a dusk survey', ({ given, when, and, then }) => {
    openCreateSurvey(given);

    when(/^the admin enters the survey name "(.*)"$/, (name: string) => {
      fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), name);
    });

    and(/^the admin enters the postcode "(.*)"$/, (postcode: string) => {
      fireEvent.changeText(screen.getByPlaceholderText('Input survey postcode'), postcode);
    });

    and('the admin picks a survey date', () => {
      fireEvent.press(screen.getByTestId('survey-date-input'));
      fireEvent(screen.UNSAFE_getByType(DateTimePicker), 'change', { type: 'set' }, new Date(2099, 4, 1));
    });

    and('the admin chooses a dusk survey', () => {
      fireEvent.press(screen.getByRole('radio', { name: 'Dusk' }));
    });

    and('the admin continues', () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    then('the survey is saved starting 15 minutes before sunset and ending 90 minutes after', async () => {
      await waitFor(() => expect(service.updateSurvey).toHaveBeenCalled());
      const { startTime, sunsetTime, endTime } = service.updateSurvey.mock.calls[0][1];
      expect(sunsetTime!.getTime() - startTime!.getTime()).toBe(15 * 60_000);
      expect(endTime!.getTime() - sunsetTime!.getTime()).toBe(90 * 60_000);
    });
  });

  test('Admin marks the site instead of typing its postcode', ({ given, and, when, then }) => {
    openCreateSurvey(given);

    and(/^the postcode nearest the site is "(.*)"$/, (nearest: string) => {
      mockPostcodes({ nearest });
    });

    when(/^the admin enters the survey name "(.*)"$/, (name: string) => {
      fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), name);
    });

    and('the admin marks the site on the map', () => markSite(51.4545, -2.5879));

    then(/^the postcode is filled in as "(.*)"$/, async (postcode: string) => {
      expect(await screen.findByDisplayValue(postcode)).toBeOnTheScreen();
    });

    when('the admin continues', () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    then(/^the survey is saved with the site pin and postcode "(.*)"$/, async (postcode: string) => {
      await waitFor(() => expect(service.updateSurvey).toHaveBeenCalledWith(
        'survey-1',
        expect.objectContaining({ postcode, sitePin: { latitude: 51.4545, longitude: -2.5879 } }),
      ));
    });
  });
});
