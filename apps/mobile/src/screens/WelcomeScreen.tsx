import React, { useState } from "react";
import { Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from "@services/legal";
import Logo from "@assets/illustrations/logo.svg"
import { textStyles } from '@theme/fonts';
import { colours } from '@theme/colours';
import { ButtonGroup } from "@components/Common/Button";
import { Menu } from "@components/Common/Icons";
import { RecentSurveysPanel } from "@components/Navigation/RecentSurveysPanel";
import { screen } from "@theme/screen";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@navigators/index";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { forgetRecentSurvey, type RecentSurvey } from "@services/recentSurveys";
import { useRecentSurveys } from "../hooks/useRecentSurveys";
import { useOpenRecentSurvey } from "../hooks/useOpenRecentSurvey";

type Nav = NativeStackNavigationProp<RootStackParamList>;

export function WelcomeScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const insets = useSafeAreaInsets();
    const { surveys, refresh } = useRecentSurveys();
    const [menuOpen, setMenuOpen] = useState(false);
    const { opening, failed, open, dismissFailure } = useOpenRecentSurvey((entry, context) => {
        setMenuOpen(false);
        if (entry.role === "admin") {
            navigation.navigate("Admin", { screen: "SurveyStatusScreen", params: { surveyId: entry.surveyId } });
            return;
        }
        const surveyor = context.surveyors.find((s) => s.id === entry.surveyorId);
        navigation.navigate("Surveyor", {
            screen: "CodeConfirmationScreen",
            params: { surveyId: entry.surveyId, returning: true, surveyorId: surveyor?.id },
        });
    });

    const closeMenu = () => {
        setMenuOpen(false);
        dismissFailure();
    };

    const removeSurvey = async (entry: RecentSurvey) => {
        await forgetRecentSurvey(entry.surveyId, entry.role);
        if (failed?.surveyId === entry.surveyId && failed.role === entry.role) dismissFailure();
        await refresh();
    };

    return (
        <View style={styles.welcomeScreen}>
            <TouchableOpacity
                style={[styles.menuButton, { top: insets.top + 16 }]}
                accessibilityRole="button"
                accessibilityLabel="Recent surveys"
                hitSlop={12}
                onPress={() => setMenuOpen(true)}
            >
                <Menu />
            </TouchableOpacity>
            <View >
                <Logo width={150} />
            </View>
            <ButtonGroup variant="dark"
                labels={[
                    'Join as Survey Admin',
                    'Join as Surveyor']}
                onPress={[
                    () => navigation.navigate('Admin'),
                    () => navigation.navigate('Surveyor')
                ]}
            />
            <View style={[styles.bottom, { bottom: insets.bottom + 8 }]} testID="welcome-bottom">
                <Text style={styles.bappLogo}>BAPP</Text>
                <View style={styles.footer}>
                    <Text style={styles.footerLink} accessibilityRole="link" onPress={() => void Linking.openURL(PRIVACY_URL)}>Privacy</Text>
                    <Text style={styles.footerLink} accessibilityRole="link" onPress={() => void Linking.openURL(TERMS_URL)}>Terms</Text>
                    {SUPPORT_EMAIL && (
                        <Text style={styles.footerLink} accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}>Support</Text>
                    )}
                </View>
            </View>
            <RecentSurveysPanel
                visible={menuOpen}
                surveys={surveys}
                opening={opening}
                failed={failed}
                onClose={closeMenu}
                onOpen={open}
                onRemove={removeSurvey}
                onDismissFailure={dismissFailure}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    welcomeScreen: {
        ...screen.baseScreen,


    },
    menuButton: {
        position: "absolute",
        right: 16,
        zIndex: 1,
    },
    // The wordmark and the footer links share one column pinned above the
    // home indicator, so they can't overlap whatever the safe-area inset.
    bottom: {
        position: "absolute",
        alignItems: "center",
        gap: 16,
    },
    bappLogo: {
        ...textStyles.bappLogo,
        color: colours.light,
        textAlign: "center"
    },
    footer: {
        flexDirection: "row",
        gap: 24,
    },
    footerLink: {
        ...textStyles.info,
        color: colours.placeholderText,
        textDecorationLine: "underline",
    },
})