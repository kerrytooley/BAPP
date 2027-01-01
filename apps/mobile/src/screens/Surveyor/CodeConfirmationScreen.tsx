import { Title } from "@components/Common/Titles";
import { screen } from "@theme/screen";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useActiveSurvey } from "@services/ActiveSurveyProvider";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { SurveyorStackParamList } from "@navigators/SurveyorNavigator";
import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Button, InlineButton } from "@components/Common/Button";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { formatDate } from "@utils/dateTimeUtils";
import ClipboardIllustration from "@assets/illustrations/clipboard.svg"
import { textStyles } from "@theme/fonts";
import { Skeleton } from "@components/Display/Skeleton";
import { DirectionsButton } from "@components/Location/DirectionsButton";

type Nav = NativeStackNavigationProp<SurveyorStackParamList>;

export function CodeConfirmationScreen(
): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const { surveyId, returning = false, surveyorId } = useRoute<RouteProp<SurveyorStackParamList, 'CodeConfirmationScreen'>>().params;

    const { context } = useActiveSurvey();
    const survey = context?.survey;
    const knownSurveyor = surveyorId ? context?.surveyors.find((s) => s.id === surveyorId) : undefined;

    const handleContinue = () => knownSurveyor
        ? navigation.navigate("WelcomeBackScreen", { surveyId, surveyorId: knownSurveyor.id })
        : navigation.navigate("SelectSurveyorScreen", { surveyId });

    const handleWrongSurvey = () => returning
        ? (navigation.navigate as unknown as (name: string) => void)("Welcome")
        : navigation.goBack();

    // No context yet means the survey is still loading, not that its details are missing.
    // Postcode and date are optional when an admin creates a survey, so leave them out when absent.
    const surveyTitle = survey?.name
        ? [survey.name, survey.postcode].filter(Boolean).join(" - ")
        : "Survey name not found";

    const surveyDate = survey?.date ? formatDate(survey.date) : null;

    return (
        <View style={styles.screen}>
            <View style={{ width: "100%", gap: 24 }}>
                <ScreenHeader navigation={navigation} />
                <ClipboardIllustration width={180} height={180} style={styles.illustration} />
                <Title testID="confirmation-heading" title={returning ? "Is this your survey?" : "You are joining:"} />
                <View style={{ paddingVertical: 24 }}>
                    {survey
                        ? <>
                            <Text testID="confirmation-survey-title" style={styles.text}>{surveyTitle}</Text>
                            {surveyDate && <Text testID="confirmation-survey-date" style={styles.text}>{surveyDate}</Text>}
                        </>
                        : <Skeleton testID="confirmation-survey-skeleton" accessibilityLabel="Loading survey" lines={2} lineHeight={24} centred />}
                </View>
                {survey && <DirectionsButton survey={survey} />}
            </View>

            <View style={{ alignItems: "center", gap: 16 }}>
                <Button label="Continue" variant="light" disabled={!survey} onPress={handleContinue} />
                <InlineButton label="Doesn't look right?" onPress={handleWrongSurvey} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: {
        ...screen.justifyScreen,
    },
    content: {
        ...screen.content
    },
    illustration: {
        alignSelf: "center",
    },
    text: {
        ...textStyles.title,
        textAlign: "center"
    }
})