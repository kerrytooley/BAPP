import React, { useRef, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import type { NavigationState, PartialState } from '@react-navigation/native';
import { useFonts, OleoScript_700Bold } from '@expo-google-fonts/oleo-script';
import { OpenSans_400Regular, OpenSans_600SemiBold } from '@expo-google-fonts/open-sans';
import { ArchivoBlack_400Regular } from '@expo-google-fonts/archivo-black';
import { ActionSheetProvider } from '@expo/react-native-action-sheet';
import { RootNavigator, type RootStackParamList } from '@navigators/index';
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { SurveyServiceProvider } from '@services/surveyServiceContext';
import { ActiveSurveyProvider } from '@services/ActiveSurveyProvider';
import { LoadingOverlayProvider } from '@services/LoadingOverlayProvider';
import { useFirebaseService } from './src/hooks/useFirebaseService';
import { FirebaseConnectionError } from '@components/FirebaseConnectionError';
import { UpdateRequired } from '@components/UpdateRequired';
import { useUpdateRequired } from './src/hooks/useUpdateRequired';
import { useJoinLinks } from './src/hooks/useJoinLinks';

type AnyNavigationState = NavigationState | PartialState<NavigationState>;

/**
 * Walk from the root navigation state down through nested navigators to the
 * focused leaf route and return its `surveyId` param (if any), or the survey a new visit
 * is being added to (`visitOf`). This is what the
 * ActiveSurveyProvider subscribes to, so it always tracks the survey the user
 * is currently looking at.
 */
export function findActiveSurveyId(state: AnyNavigationState | undefined): string | undefined {
  if (!state || state.routes.length === 0) return undefined;
  const index = state.index ?? state.routes.length - 1;
  const route = state.routes[index];
  if (route.state) {
    const nested = findActiveSurveyId(route.state as AnyNavigationState);
    if (nested !== undefined) return nested;
  }
  const params = route.params as { surveyId?: string; visitOf?: string } | undefined;
  return params?.surveyId ?? params?.visitOf;
}

const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Back to the start, once a survey this device lost has been removed. */
function leaveToWelcome(): void {
  if (navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'Welcome' }] });
}

/** A survey link opens the surveyor's code screen, which joins with the code. */
function openJoinLink(code: string): void {
  navigationRef.navigate('Surveyor', { screen: 'InputCodeScreen', params: { linkCode: code, linkAt: Date.now() } });
}

export default function App(): React.JSX.Element | null {
  const [fontsLoaded] = useFonts({ OleoScript_700Bold, OpenSans_400Regular, OpenSans_600SemiBold, ArchivoBlack_400Regular });
  const { service, ready, failed, error, retry } = useFirebaseService();
  const [activeSurveyId, setActiveSurveyId] = useState<string | undefined>(undefined);
  const update = useUpdateRequired();
  // A link can arrive before the navigator is ready (it launched the app); keep it until then.
  const pendingLink = useRef<string | null>(null);
  useJoinLinks((code) => {
    if (navigationRef.isReady()) openJoinLink(code);
    else pendingLink.current = code;
  });

  if (!fontsLoaded || !ready) return null;

  const content = update.required ? (
    <UpdateRequired storeUrl={update.storeUrl} />
  ) : failed ? (
    <FirebaseConnectionError onRetry={retry} detail={__DEV__ ? error?.message : undefined} />
  ) : (
    <NavigationContainer
      ref={navigationRef}
      onReady={() => {
        const code = pendingLink.current;
        pendingLink.current = null;
        if (code) openJoinLink(code);
      }}
      onStateChange={(state) => setActiveSurveyId(findActiveSurveyId(state))}
    >
      <ActiveSurveyProvider surveyId={activeSurveyId} onLeave={leaveToWelcome}>
        {/* Taps that no control handles dismiss the keyboard (number pads and multiline notes have no return to close).
            Only claims the touch while the keyboard is open, otherwise it swallows ScrollView drags. */}
        <View
          style={{ flex: 1 }}
          onStartShouldSetResponder={() => Keyboard.isVisible()}
          onResponderRelease={() => Keyboard.dismiss()}
        >
          <RootNavigator />
        </View>
      </ActiveSurveyProvider>
    </NavigationContainer>
  );

  const app = (
    <GestureHandlerRootView style={{ flex: 1 }} >
      <SafeAreaProvider>
        <ActionSheetProvider>
          {/* Outside the bottom-sheet host so the loader also covers open sheets. */}
          <LoadingOverlayProvider>
            <BottomSheetModalProvider>
              <StatusBar style="light" />
              {content}
            </BottomSheetModalProvider>
          </LoadingOverlayProvider>
        </ActionSheetProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );

  return service ? <SurveyServiceProvider value={service}>{app}</SurveyServiceProvider> : app;
}

