import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Button } from "@components/Common/Button";
import { CodeInput } from "@components/Interactive/CodeInput";
import { Title } from "@components/Common/Titles";
import { SurveyorStackParamList } from "@navigators/SurveyorNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { screen } from "@theme/screen";
import React, { useEffect, useRef, useState } from "react"
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { useSurveyService } from "../../services/surveyServiceContext";
import PadlockIllustration from "@assets/illustrations/padlock.svg"
import { isBlank, SurveyNotFoundError, validateSurveyCode } from "@bapp/domain";
import { recordRecentSurvey } from "@services/recentSurveys";
import { logEvent, reportError } from "@services/crashReporting";
import { haptics } from "@services/haptics";
import { useAsyncAction } from "../../hooks/useAsyncAction";

type Nav = NativeStackNavigationProp<SurveyorStackParamList>;

export const NO_SURVEY_MESSAGE = "Oops! Looks like there's no survey matching that code";
export const JOIN_FAILED_MESSAGE = "Couldn't load the survey. Check your connection and try again";

export function InputCodeScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    // Opened from a survey link: the code is filled in and joined straight away.
    const { linkCode, linkAt } = useRoute<RouteProp<SurveyorStackParamList, 'InputCodeScreen'>>().params ?? {};
    const [code, setCode] = useState(linkCode ?? '');
    const [joinError, setJoinError] = useState<string | null>(null);
    const service = useSurveyService();
    const codeError = validateSurveyCode(code);
    const showCodeError = !!codeError && (code.trim().length >= 6 || /[^a-z0-9]/i.test(code.trim()));

    const join = useAsyncAction(async (value: string) => {
        try {
            logEvent(`Joining survey with surveyor code "${value}"`);
            const surveyContext = await service.joinSurvey(value);
            void recordRecentSurvey(surveyContext.survey, "surveyor");

            logEvent(`Joined survey ${surveyContext.survey.id} using surveyor code "${value}"`);
            navigation.navigate('CodeConfirmationScreen', { surveyId: surveyContext.survey.id });
        } catch (e) {
            haptics.error();
            reportError(e, `Error joining survey for surveyor code "${value}"`);
            setJoinError(e instanceof SurveyNotFoundError ? NO_SURVEY_MESSAGE : JOIN_FAILED_MESSAGE);
        }
    }, { loadingMessage: "Joining survey…" });

    const handleChangeCode = (value: string) => {
        setCode(value);
        setJoinError(null);
    };

    // Each tap on a link (linkAt) joins once, even if the screen re-renders.
    const joinedLink = useRef<number | undefined>(undefined);
    useEffect(() => {
        if (!linkCode || linkAt === undefined || joinedLink.current === linkAt) return;
        joinedLink.current = linkAt;
        setCode(linkCode);
        setJoinError(null);
        void join.run(linkCode);
    }, [linkCode, linkAt, join.run]);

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
                    </View>
                    <Button
                        variant="light"
                        label="Continue"
                        disabled={isBlank(code) || !!codeError}
                        loading={join.pending}
                        onPress={() => join.run(code)}
                    />
                </ScrollView>
            </KeyboardAvoidingView >
        </View>
    )
}

const styles = StyleSheet.create({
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
