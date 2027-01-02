import React, { useState } from 'react';
import { Image } from 'react-native';
import { loadFeature, defineFeature } from 'jest-cucumber';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import type { SurveyService } from '@bapp/domain';
import { ActiveSurveyProvider } from '@services/ActiveSurveyProvider';
import { LoadingOverlayProvider } from '@services/LoadingOverlayProvider';
import { SurveyServiceProvider } from '@services/surveyServiceContext';
import { recordTermsAccepted } from '@services/legal';
import { RootNavigator, type RootStackParamList } from '@navigators/index';
import { findActiveSurveyId } from '../../../App';
import { createRealService } from '../../helpers/flowApp';

const feature = loadFeature('./tests/features/integration/add-visit.feature');
const navigation = createNavigationContainerRef<RootStackParamList>();

function TestApp({ service }: { service: SurveyService }) {
  const [surveyId, setSurveyId] = useState<string>();
  return (
    <SurveyServiceProvider value={service}>
      <LoadingOverlayProvider>
        <BottomSheetModalProvider>
          <NavigationContainer ref={navigation} onStateChange={(state) => setSurveyId(findActiveSurveyId(state))}>
            <ActiveSurveyProvider surveyId={surveyId}>
              <RootNavigator />
            </ActiveSurveyProvider>
          </NavigationContainer>
        </BottomSheetModalProvider>
      </LoadingOverlayProvider>
    </SurveyServiceProvider>
  );
}

defineFeature(feature, (test) => {
  test('Admin adds a visit with a different number of surveyors', ({ given, when, then, and }) => {
    const service = createRealService();
    let firstId: string;
    let visitId: string;

    given('a survey with a boundary and two positioned surveyors', async () => {
      await recordTermsAccepted();
      firstId = (await service.createSurvey()).id;
      await service.updateSurvey(firstId, { name: 'Old Mill Barn', postcode: 'SW1A 1AA', date: new Date(2027, 5, 14) });
      await service.setBoundaryImage(firstId, 'boundary.png', new Uint8Array([1, 2, 3]));
      for (const [name, isLead, x] of [['Alice', true, 0.2], ['Bob', false, 0.8]] as const) {
        const { id } = await service.addLocation(firstId, { boundaryPosition: { x, y: 0.5 } });
        await service.addSurveyor(firstId, { name, isLead, locationId: id });
      }
    });

    when('the admin starts another visit from its status', async () => {
      jest.spyOn(Image, 'getSize').mockImplementation(((_uri: string, success: (w: number, h: number) => void) => success(100, 100)) as typeof Image.getSize);
      render(<TestApp service={service} />);
      navigation.navigate('Admin', { screen: 'SurveyStatusScreen', params: { surveyId: firstId } });
      fireEvent.press(await screen.findByText('Add another visit'));
    });

    then('the site is filled in and the date is blank', async () => {
      expect(await screen.findByText('Add Another Visit')).toBeOnTheScreen();
      expect(await screen.findByDisplayValue('Old Mill Barn')).toBeOnTheScreen();
      expect(screen.getByDisplayValue('SW1A 1AA')).toBeOnTheScreen();
      expect(screen.queryByText('14/06/2027')).toBeNull();
    });

    when('the admin continues to the surveyors', async () => {
      fireEvent.press(screen.getByText('Continue'));
      await screen.findByText('Save Your Admin Code');
      await waitFor(() => expect(screen.getByLabelText('Continue')).toBeEnabled());
      fireEvent.press(screen.getByText('Continue'));
      await screen.findByText(/This is the boundary from the earlier visit/);
      fireEvent.press(screen.getByText('Continue'));
      await screen.findByText(/Positions are copied from the earlier visit/);
    });

    and('names only the lead and removes the unnamed position', async () => {
      visitId = findActiveSurveyId(navigation.getRootState())!;
      expect(visitId).not.toBe(firstId);
      fireEvent.changeText(await screen.findByTestId('lead-surveyor-name-input'), 'Cara');
      fireEvent.press(screen.getByText('Continue'));
      fireEvent.press(await screen.findByText('Remove and continue'));
      await screen.findByText('Review Survey Details');
    });

    then('the new visit has one surveyor and the same boundary position', async () => {
      const visit = await service.getSurveyContext(visitId);
      expect(visit.surveyors.map((s) => s.name)).toEqual(['Cara']);
      expect(visit.locations.map((l) => l.boundaryPosition)).toEqual([{ x: 0.2, y: 0.5 }]);
      expect(visit.survey.date).toBeNull();
    });

    and('the first visit still has both its surveyors', async () => {
      const first = await service.getSurveyContext(firstId);
      const visit = await service.getSurveyContext(visitId);
      expect(first.surveyors.map((s) => s.name)).toEqual(['Alice', 'Bob']);
      expect(first.locations).toHaveLength(2);
      expect(visit.survey.projectId).toBe(first.survey.projectId);
    });
  });
});
