jest.mock('@react-navigation/native', () =>
  require('../../helpers/reactNavigationMock'),
);

import { loadFeature, defineFeature } from 'jest-cucumber';
import { act, screen, fireEvent, waitFor } from '@testing-library/react-native';
import type { SurveyCodes, SurveyContext, Unsubscribe } from '@bapp/domain';
import { CreateSurvey } from '@screens/Admin/CreateSurvey';
import { recordTermsAccepted } from '@services/legal';
import { InputCodeScreen } from '@screens/Surveyor/InputCodeScreen';
import { CodeConfirmationScreen } from '@screens/Surveyor/CodeConfirmationScreen';
import { SaveAdminCodeScreen } from '@screens/Admin/SaveAdminCodeScreen';
import { ShareCodeScreen } from '@screens/Admin/ShareCodeScreen';
import { LOADING_SHOW_DELAY_MS } from '../../../src/hooks/useDelayedVisibility';
import { buildContext, buildSurvey } from '../../helpers/factories';
import {
  createMockService,
  renderWithActiveSurvey,
  renderWithService,
  type MockSurveyService,
} from '../../helpers/testUtils';
import {
  mockNavigate,
  resetNavigationMock,
  setRouteParams,
} from '../../helpers/reactNavigationMock';

const feature = loadFeature('./tests/features/integration/loading-feedback.feature');

/** A promise the scenario resolves when it chooses, to hold an action "in flight". */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const loadingOverlay = () => screen.queryByTestId('loading-overlay');

defineFeature(feature, (test) => {
  let service: MockSurveyService;

  beforeEach(() => {
    resetNavigationMock();
    setRouteParams({ surveyId: 'survey-1' });
    service = createMockService();
  });

  const enterCodeAndContinue = (step: (text: RegExp, fn: (code: string) => void) => void) => {
    step(/^the surveyor enters the code "(.*)" and continues$/, (code: string) => {
      fireEvent.changeText(screen.getByPlaceholderText('XXXXXX'), code);
      fireEvent.press(screen.getByText('Continue'));
    });
  };

  const loadingScreenSays = (step: (text: RegExp, fn: (message: string) => Promise<void>) => void) => {
    step(/^a loading screen says "(.*)"$/, async (message: string) => {
      expect(await screen.findByTestId('loading-overlay')).toBeOnTheScreen();
      expect(screen.getByText(message)).toBeOnTheScreen();
    });
  };

  const loadingScreenGoesAway = (step: (text: string, fn: () => Promise<void>) => void) => {
    step('the loading screen goes away', async () => {
      await waitFor(() => expect(loadingOverlay()).not.toBeOnTheScreen());
    });
  };

  test('Creating a survey shows progress until the admin code screen', ({ given, and, when, then }) => {
    const save = deferred<ReturnType<typeof buildSurvey>>();

    given('the create survey screen is open', async () => {
      // An admin who has agreed to the terms already, so Continue creates the survey.
      await recordTermsAccepted();
      renderWithActiveSurvey(<CreateSurvey />, service, undefined);
    });

    and('creating the survey takes a while', () => {
      service.updateSurvey.mockReturnValue(save.promise);
    });

    when(/^the admin enters the survey name "(.*)"$/, (name: string) => {
      fireEvent.changeText(screen.getByPlaceholderText('Input survey name'), name);
    });

    and('the admin continues', () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    then('the Continue button shows it is busy', async () => {
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Continue' })).toBeBusy(),
      );
      expect(screen.getByTestId('button-spinner')).toBeOnTheScreen();
    });

    loadingScreenSays(and);

    when('the survey finishes saving', async () => {
      await act(async () => save.resolve(buildSurvey()));
    });

    then('the admin is taken to save their admin code', () => {
      expect(mockNavigate).toHaveBeenCalledWith('SaveAdminCodeScreen', { surveyId: 'survey-1' });
    });

    loadingScreenGoesAway(and);
  });

  test('Joining a survey shows progress and ignores repeated taps', ({ given, and, when, then }) => {
    const join = deferred<SurveyContext>();

    given('the input code screen is open', () => {
      renderWithService(<InputCodeScreen />, service);
    });

    and('joining the survey takes a while', () => {
      service.joinSurvey.mockReturnValue(join.promise);
    });

    enterCodeAndContinue(when);

    and('the surveyor taps Continue again', () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    loadingScreenSays(then);

    and('the survey is only joined once', () => {
      expect(service.joinSurvey).toHaveBeenCalledTimes(1);
    });

    when('the survey finishes joining', async () => {
      await act(async () => join.resolve(buildContext({ survey: buildSurvey({ id: 'joined-survey' }) })));
    });

    then('the surveyor is taken to confirm the code', () => {
      expect(mockNavigate).toHaveBeenCalledWith('CodeConfirmationScreen', { surveyId: 'joined-survey' });
    });

    loadingScreenGoesAway(and);
  });

  test('A failed join clears the progress and shows the error', ({ given, and, when, then }) => {
    given('the input code screen is open', () => {
      renderWithService(<InputCodeScreen />, service);
    });

    and('joining the survey will fail', () => {
      jest.spyOn(console, 'error').mockImplementation(() => { });
      service.joinSurvey.mockRejectedValue(new Error('offline'));
    });

    enterCodeAndContinue(when);

    then(/^the error "(.*)" is shown$/, async (message: string) => {
      expect(await screen.findByText(message)).toBeOnTheScreen();
    });

    loadingScreenGoesAway(and);

    and('the Continue button can be tapped again', () => {
      const button = screen.getByRole('button', { name: 'Continue' });
      expect(button).not.toBeBusy();
      fireEvent.press(button);
      expect(service.joinSurvey).toHaveBeenCalledTimes(2);
    });
  });

  test("A quick join doesn't flash the loading screen", ({ given, when, then, and }) => {
    given('the input code screen is open', () => {
      renderWithService(<InputCodeScreen />, service);
    });

    enterCodeAndContinue(when);

    then('the surveyor is taken to confirm the code', async () => {
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('CodeConfirmationScreen', { surveyId: 'survey-1' }));
    });

    and('the loading screen is never shown', async () => {
      expect(loadingOverlay()).not.toBeOnTheScreen();
      await act(() => new Promise((r) => setTimeout(r, LOADING_SHOW_DELAY_MS * 2)));
      expect(loadingOverlay()).not.toBeOnTheScreen();
    });
  });

  test('A joined survey shows placeholders while its details load', ({ given, then, when }) => {
    let emit: ((context: SurveyContext) => void) | null = null;

    given('the code confirmation screen is open before the survey has loaded', () => {
      service.subscribeSurveyContext = jest.fn((_id: string, callback: (ctx: SurveyContext) => void): Unsubscribe => {
        emit = callback;
        return jest.fn();
      });
      renderWithActiveSurvey(<CodeConfirmationScreen />, service);
    });

    then('placeholders are shown instead of the survey details', () => {
      expect(screen.getByTestId('confirmation-survey-skeleton')).toBeOnTheScreen();
      expect(screen.queryByTestId('confirmation-survey-title')).toBeNull();
    });

    when('the survey details arrive', () => {
      act(() => emit?.(buildContext()));
    });

    then(/^the survey name "(.*)" is shown$/, (title: string) => {
      expect(screen.getByTestId('confirmation-survey-title')).toHaveTextContent(title);
      expect(screen.queryByTestId('confirmation-survey-skeleton')).toBeNull();
    });
  });

  /** Opens `ui` with a survey subscription that stays empty until the returned `emit` is called. */
  // Codes are loaded apart from the survey (only admins can read them), so the
  // screen can have its survey and still be waiting for the codes.
  const openBeforeLoaded = (ui: React.JSX.Element) => {
    let emit: ((context: SurveyContext) => void) | null = null;
    let resolveCodes: ((codes: SurveyCodes) => void) | null = null;
    service.subscribeSurveyContext = jest.fn((_id: string, callback: (ctx: SurveyContext) => void): Unsubscribe => {
      emit = callback;
      return jest.fn();
    });
    service.getCodes = jest.fn((_id: string) => new Promise<SurveyCodes>((resolve) => { resolveCodes = resolve; }));
    renderWithActiveSurvey(ui, service);
    return async (codes: Partial<SurveyCodes>) => {
      act(() => emit?.(buildContext({ survey: buildSurvey() })));
      await waitFor(() => expect(resolveCodes).not.toBeNull());
      await act(async () => resolveCodes?.({ adminCode: 'unused1', surveyorCode: 'unused2', ...codes }));
    };
  };

  const expectCodePlaceholder = () => {
    expect(screen.getByLabelText('Generating code')).toBeOnTheScreen();
    expect(screen.queryByTestId('survey-code')).not.toBeOnTheScreen();
  };

  const expectSharableCode = (code: string) => {
    expect(screen.getByTestId('survey-code')).toHaveTextContent(code);
    expect(screen.queryByLabelText('Generating code')).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Share survey code' })).toBeEnabled();
  };

  test('A new admin code shows a placeholder until it has been generated', ({ given, then, and, when }) => {
    let arrive: (codes: Partial<SurveyCodes>) => Promise<void> = async () => { };

    given('the save admin code screen is open before the survey has loaded', () => {
      arrive = openBeforeLoaded(<SaveAdminCodeScreen />);
    });

    then('a code placeholder is shown instead of the admin code', expectCodePlaceholder);

    and("the admin can't continue or share yet", () => {
      expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Share survey code' })).toBeDisabled();
    });

    when(/^the admin code "(.*)" arrives$/, async (code: string) => {
      await arrive({ adminCode: code });
    });

    then(/^the admin code "(.*)" is shown and can be shared$/, (code: string) => {
      expectSharableCode(code);
      expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    });
  });

  test('The surveyor code shows a placeholder until it has been generated', ({ given, then, when }) => {
    let arrive: (codes: Partial<SurveyCodes>) => Promise<void> = async () => { };

    given('the share code screen is open before the survey has loaded', () => {
      arrive = openBeforeLoaded(<ShareCodeScreen />);
    });

    then('a code placeholder is shown instead of the surveyor code', expectCodePlaceholder);

    when(/^the surveyor code "(.*)" arrives$/, async (code: string) => {
      await arrive({ surveyorCode: code });
    });

    then(/^the surveyor code "(.*)" is shown and can be shared$/, expectSharableCode);
  });
});
