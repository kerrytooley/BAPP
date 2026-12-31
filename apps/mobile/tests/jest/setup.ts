/* eslint-disable @typescript-eslint/no-var-requires */
// RNTL v13 registers its Jest matchers automatically on import; the former
// '@testing-library/react-native/extend-expect' entry point was removed.

// Silence the reanimated warning and provide a functional mock.
jest.mock('react-native-reanimated', () => {
  const Reanimated = require('react-native-reanimated/mock');
  // The mock omits `call`, which some versions of the library reference.
  Reanimated.default.call = () => undefined;
  return Reanimated;
});

// Gesture handler ships an official Jest setup that stubs the native module.
require('react-native-gesture-handler/jestSetup');

// Gesture handler 3 throws in dev if a GestureDetector has no
// GestureHandlerRootView ancestor. App.tsx provides one; component tests
// render without it, so skip the check. Jest loads the package from lib/module
// (stack traces show src/ via source maps).
jest.mock('react-native-gesture-handler/lib/module/v3/detectors/useEnsureGestureHandlerRootView', () => ({
  useEnsureGestureHandlerRootView: () => undefined,
}));
// Installing worklet UI-runtime bindings needs the native runtime; use the
// library's web no-op instead.
jest.mock('react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings', () => ({
  installUIRuntimeBindings: () => undefined,
}));

// @gorhom/bottom-sheet renders through reanimated/gesture-handler; use the
// library-provided mock so its children render synchronously in tests.
jest.mock('@gorhom/bottom-sheet', () => require('@gorhom/bottom-sheet/mock'));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

beforeEach(async () => {
  const storage = require('@react-native-async-storage/async-storage');
  await (storage.default ?? storage).clear();
});

// Screens record recent surveys in the background (e.g. after opening one).
// Let those saves finish before the next test clears storage, or they land in
// it and a survey that test removed comes back.
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  // Files that mock the module have nothing queued.
  await require('@services/recentSurveys').recentSurveysSettled?.();
});

// The maps are native. Tests move one with
// fireEvent(screen.getByTestId('native-map'), 'cameraMove', {...}).
jest.mock('expo-maps', () => {
  const React = require('react');
  const { View } = require('react-native');
  const map = (provider: string) => ({
    View: (props: object) => React.createElement(View, { testID: 'native-map', provider, ...props }),
    MapType: { HYBRID: 'HYBRID' },
  });
  return { AppleMaps: map('apple'), GoogleMaps: map('google') };
});

// Provide stable safe-area insets without needing a SafeAreaProvider wrapper.
jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  return {
    ...actual,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

// Quieten noisy act(...) / animation warnings that are irrelevant to assertions.
const originalWarn = console.warn;
const originalError = console.error;
beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => { });
  jest.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    const message = String(args[0] ?? '');
    if (message.includes('useNativeDriver') || message.includes('componentWillReceiveProps')) {
      return;
    }
    originalWarn(...(args as []));
  });
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    const message = String(args[0] ?? '');
    // TouchableOpacity's press opacity animation schedules a post-test state
    // update that React flags as outside act(); it is a known false positive.
    if (message.includes('not wrapped in act')) {
      return;
    }
    originalError(...(args as []));
  });
});
