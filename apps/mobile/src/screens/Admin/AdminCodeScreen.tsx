import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Button } from "@components/Common/Button";
import { CodeInput } from "@components/Interactive/CodeInput";
import { Title } from "@components/Common/Titles";
import { AdminStackParamList } from "@navigators/AdminNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { screen } from "@theme/screen";
import React, { useState } from "react";
import { useNavigation } from "@react-navigation/native";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { useSurveyService } from "@services/surveyServiceContext";
import PadlockIllustration from "@assets/illustrations/padlock.svg"
import { isBlank, SurveyNotFoundError, validateSurveyCode } from "@bapp/domain";
import { recordRecentSurvey } from "@services/recentSurveys";
import { logEvent, reportError } from "@services/crashReporting";
import { ConfirmModal } from "@components/Modals/ConfirmModal";
import { haptics } from "@services/haptics";
import { useAsyncAction } from "../../hooks/useAsyncAction";

type Nav = NativeStackNavigationProp<AdminStackParamList>;

type ResumeError = "notFound" | "connection";

const RESUME_ERRORS: Record<ResumeError, { title: string; message: string }> = {
    notFound: {
        title: "Survey not found",
        message: "No survey matches that admin code. Please check and try again.",
    },
    connection: {
        title: "Couldn't load the survey",
        message: "Check your connection and try again.",
    },
};

export function AdminCodeScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const [code, setCode] = useState('');
    const [resumeError, setResumeError] = useState<ResumeError | null>(null);
    const service = useSurveyService();
    const codeError = validateSurveyCode(code);
    const showCodeError = !!codeError && (code.trim().length >= 6 || /[^a-z0-9]/i.test(code.trim()));
    const resume = useAsyncAction(async () => {
        try {
            logEvent(`Resuming survey with admin code "${code}"`);
            const { survey } = await service.resumeSurvey(code);
            void recordRecentSurvey(survey, "admin");
            navigation.navigate('SurveyStatusScreen', { surveyId: survey.id });
        } catch (e) {
            reportError(e, `Error resuming survey for admin code "${code}"`);
            haptics.error();
            setResumeError(e instanceof SurveyNotFoundError ? "notFound" : "connection");
        }
    }, { loadingMessage: "Opening survey…" });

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
                        <Title title="Enter Admin Code" subtitle="Enter the admin code for the survey you want to continue" />
                        <View >
                            <CodeInput testID="admin-code-input" placeholder="XXXXXX" value={code} onChangeText={setCode} error={showCodeError ? codeError : null} />
                        </View>
                    </View>
                    <Button
                        variant="light"
                        label="Continue"
                        disabled={isBlank(code) || !!codeError}
                        loading={resume.pending}
                        onPress={resume.run}
                    />
                </ScrollView>
            </KeyboardAvoidingView >
            <ConfirmModal
                visible={resumeError !== null}
                title={RESUME_ERRORS[resumeError ?? "notFound"].title}
                message={RESUME_ERRORS[resumeError ?? "notFound"].message}
                confirmLabel="OK"
                onConfirm={() => setResumeError(null)}
            />
        </View>

    );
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
