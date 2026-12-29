import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Button } from "@components/Common/Button";
import { CodeInput } from "@components/Interactive/CodeInput";
import { Title } from "@components/Common/Titles";
import { SurveyorStackParamList } from "@navigators/SurveyorNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { screen } from "@theme/screen";
import React, { useState } from "react"
import { useNavigation } from "@react-navigation/native";
import { KeyboardAvoidingView, Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSurveyService } from "../../services/surveyServiceContext";
import PadlockIllustration from "@assets/illustrations/padlock.svg"
import { isBlank, SURVEY_RETENTION_DAYS, SurveyNotFoundError, validateSurveyCode } from "@bapp/domain";
import { recordRecentSurvey } from "@services/recentSurveys";
import { logEvent, reportError } from "@services/crashReporting";
import { PRIVACY_URL } from "@services/legal";
import { colours } from "@theme/colours";
import { textStyles } from "@theme/fonts";

type Nav = NativeStackNavigationProp<SurveyorStackParamList>;

export const NO_SURVEY_MESSAGE = "Oops! Looks like there's no survey matching that code";
export const JOIN_FAILED_MESSAGE = "Couldn't load the survey. Check your connection and try again";

export function InputCodeScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const [code, setCode] = useState('');
    const [joinError, setJoinError] = useState<string | null>(null);
    const service = useSurveyService();
    const codeError = validateSurveyCode(code);
    const showCodeError = !!codeError && (code.trim().length >= 6 || /[^a-z0-9]/i.test(code.trim()));

    const handleChangeCode = (value: string) => {
        setCode(value);
        setJoinError(null);
    };

    return (
        <View style={screen.justifyScreen} >
            <KeyboardAvoidingView
                style={styles.codeView}
                behavior="height"
            >
                <ScrollView
                    style={screen.scroll}
                    contentContainerStyle={screen.scrollContent}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="interactive"
                >
                    <View style={styles.content}>
                        <ScreenHeader navigation={navigation} />
                        <PadlockIllustration width={180} height={180} style={styles.illustration} />
                        <Title title="Input Survey Code" subtitle="Join survey by entering code shared by lead surveyor" />

                        <CodeInput testID="survey-code-input" placeholder="XXXXXX" value={code} onChangeText={handleChangeCode} error={showCodeError ? codeError : joinError} />
                        <Text style={styles.notice}>
                            Your name and observations are shared with this survey's admin and surveyors, and deleted automatically {SURVEY_RETENTION_DAYS} days after the survey was created.{" "}
                            <Text style={styles.link} accessibilityRole="link" onPress={() => void Linking.openURL(PRIVACY_URL)}>Privacy notice</Text>
                        </Text>
                    </View>
                    <Button
                        variant="light"
                        label="Continue"
                        disabled={isBlank(code) || !!codeError}
                        onPress={async () => {
                            try {
                                logEvent('Joining survey with a surveyor code');
                                const surveyContext = await service.joinSurvey(code);
                                void recordRecentSurvey(surveyContext.survey, "surveyor");

                                logEvent(`Joined survey ${surveyContext.survey.id} using a surveyor code`);
                                navigation.navigate('CodeConfirmationScreen', { surveyId: surveyContext.survey.id });
                            } catch (e) {
                                reportError(e, 'Error joining survey with a surveyor code');
                                setJoinError(e instanceof SurveyNotFoundError ? NO_SURVEY_MESSAGE : JOIN_FAILED_MESSAGE);
                            }
                        }
                        }
                    />
                </ScrollView>
            </KeyboardAvoidingView >
        </View>
    )
}

const styles = StyleSheet.create({
    notice: {
        ...textStyles.inputText,
        color: colours.light,
    },
    link: {
        textDecorationLine: "underline",
    },
    content: {
        ...screen.content,
        justifyContent: "flex-start",
        flex: 1,
        gap: 48
    },
    codeView: {
        flex: 1,
        justifyContent: "center",
    },
    illustration: {
        alignSelf: "center",
    },
    scrollContent: {
        ...screen.scrollContent,
        height: "100%"
    }
});
