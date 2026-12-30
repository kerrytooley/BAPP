import { InputCodeScreen } from "@screens/Surveyor/InputCodeScreen";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { CodeConfirmationScreen } from "@screens/Surveyor/CodeConfirmationScreen";
import { SelectSurveyorScreen } from "@screens/Surveyor/SelectSurveyorScreen";
import { ConfirmSurveyorDetailsScreen } from "@screens/Surveyor/ConfirmSurveyorDetailsScreen";
import { SurveyorConfirmLocationScreen } from "@screens/Surveyor/SurveyorConfirmLocationScreen";
import { WeatherConditionsScreen } from "@screens/Surveyor/WeatherConditionsScreen";
import { SelectSpeciesPage } from "@screens/Surveyor/SelectSpeciesScreen";
import { CapturePhotoScreen } from "@screens/Surveyor/CapturePhotoScreen";
import { SetupCompleteScreen } from "@screens/Surveyor/SetupCompleteScreen";
import { SurveyScreen } from "@screens/Surveyor/SurveyScreen";
import { AddObservationScreen } from "@screens/Surveyor/AddObservationScreen";
import { type LocationImageType } from "@bapp/domain";
import { SurveySummaryScreen } from "@screens/Surveyor/SurveySummaryScreen";
import { EquipmentDetailsScreen } from "@screens/Surveyor/EquipmentDetailsScreen";
import { SurveyorCompleteScreen } from "@screens/Surveyor/SurveyorCompleteScreen";
import { SetupIncompleteScreen } from "@screens/Surveyor/SetupIncompleteScreen";
import { WelcomeBackScreen } from "@screens/Surveyor/WelcomeBackScreen";

/** resume: continuing unfinished setup from re-entry; edit: changing one item from the survey summary. */
export type StepMode = "resume" | "edit";

export type SurveyorStackParamList = {
    /** linkCode: from a survey link; linkAt: when it was opened, so each tap joins once. */
    InputCodeScreen: { linkCode?: string; linkAt?: number } | undefined,
    /** returning: opened from the recent surveys menu; surveyorId: who last used it on this device. */
    CodeConfirmationScreen: { surveyId: string, returning?: boolean, surveyorId?: string }
    WelcomeBackScreen: { surveyId: string, surveyorId: string }
    SelectSurveyorScreen: { surveyId: string }
    ConfirmSurveyorDetailsScreen: { surveyId: string, surveyorId: string }
    SurveyorConfirmLocationScreen: { surveyId: string, surveyorId: string, mode?: StepMode }
    WeatherConditionsScreen: { surveyId: string, surveyorId: string, locationId: string, type: "start" | "end", mode?: StepMode }
    CapturePhotoScreen: { surveyId: string, locationId: string, surveyorId: string, photoType: LocationImageType, mode?: StepMode }
    EquipmentDetailsScreen: { surveyId: string, locationId: string, surveyorId: string, mode?: StepMode };
    SetupCompleteScreen: { surveyId: string, locationId: string, surveyorId: string }
    SurveyScreen: { surveyId: string, locationId: string, surveyorId: string }
    SelectSpeciesScreen: { surveyId: string, locationId: string, surveyorId: string }
    AddObservationScreen: { surveyId: string, observationId: string, surveyorId: string, locationId: string }
    SurveySummaryScreen: { surveyId: string, surveyorId: string, locationId: string, viewOnly?: boolean }
    SurveyorCompleteScreen: { surveyId: string, surveyorId: string, locationId: string }
    SetupIncompleteScreen: { surveyId: string, surveyorId: string, locationId: string }
};

const Stack = createNativeStackNavigator<SurveyorStackParamList>();

export function SurveyorNavigator() {
    return (
        <Stack.Navigator screenOptions={{ headerShown: false }}>
            <Stack.Screen name="InputCodeScreen" component={InputCodeScreen} />
            <Stack.Screen name="CodeConfirmationScreen" component={CodeConfirmationScreen} />
            <Stack.Screen name="WelcomeBackScreen" component={WelcomeBackScreen} />
            <Stack.Screen name="SelectSurveyorScreen" component={SelectSurveyorScreen} />
            <Stack.Screen name="ConfirmSurveyorDetailsScreen" component={ConfirmSurveyorDetailsScreen} />
            <Stack.Screen name="SurveyorConfirmLocationScreen" component={SurveyorConfirmLocationScreen} />
            <Stack.Screen name="WeatherConditionsScreen" component={WeatherConditionsScreen} />
            <Stack.Screen name="CapturePhotoScreen" component={CapturePhotoScreen} />
            <Stack.Screen name="EquipmentDetailsScreen" component={EquipmentDetailsScreen} />
            <Stack.Screen name="SetupCompleteScreen" component={SetupCompleteScreen} />
            <Stack.Screen name="SurveyScreen" component={SurveyScreen} />
            <Stack.Screen name="SelectSpeciesScreen" component={SelectSpeciesPage} />
            <Stack.Screen name="AddObservationScreen" component={AddObservationScreen} />
            <Stack.Screen name="SurveySummaryScreen" component={SurveySummaryScreen} />
            <Stack.Screen name="SurveyorCompleteScreen" component={SurveyorCompleteScreen} />
            <Stack.Screen name="SetupIncompleteScreen" component={SetupIncompleteScreen} />
        </Stack.Navigator>
    )
}