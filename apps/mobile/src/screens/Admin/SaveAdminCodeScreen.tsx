import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Button } from "@components/Common/Button";
import { Title } from "@components/Common/Titles";
import { AdminStackParamList } from "@navigators/AdminNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { screen } from "@theme/screen";
import { colours } from "@theme/colours";
import { fonts, textStyles } from "@theme/fonts";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSurveyCodes } from "../../hooks/useSurveyCodes";
import { CodeShare } from "@components/Interactive/CodeShare";
import { InfoTooltip } from "@components/Common/InfoTooltip";
import KeyIllustration from "@assets/illustrations/key.svg"

type Nav = NativeStackNavigationProp<AdminStackParamList>;

const ACCESS_TEXT = "Use this code to access your admin console if you delete or wipe the app. Active surveys are found in the side menu of the homepage.";
const SHARING_TEXT = "Anyone with the admin code can edit or delete this survey, and export the results. Surveyors will receive a different link to join.";

export function SaveAdminCodeScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const { surveyId, visit } = useRoute<RouteProp<AdminStackParamList, "SaveAdminCodeScreen">>().params;
    const adminCode = useSurveyCodes(surveyId).codes?.adminCode;

    return (
        <View style={screen.justifyScreen}>
            <View style={{ width: "100%" }}>
                <ScreenHeader navigation={navigation} />
                <KeyIllustration width={180} height={180} style={styles.illustration} />
                <Title title="Save Your Admin Code" subtitle={visit ? undefined : ACCESS_TEXT} />
                {visit
                    ? <View style={styles.visitHint}>
                        <Text style={styles.visitHintText}>This visit has its own code. Other admins need this code to open it. Surveyors will also get a new link.</Text>
                        <InfoTooltip title="About your admin code" paragraphs={[ACCESS_TEXT, SHARING_TEXT]} />
                    </View>
                    : <Text style={styles.hint}>{SHARING_TEXT}</Text>
                }
            </View>
            <View style={styles.content}>
                <CodeShare value={adminCode} codeType="admin" />
            </View>
            <Button label="Continue" disabled={!adminCode} onPress={() => navigation.navigate('UploadRedLineBoundaryScreen', { surveyId, ...(visit && { visit }) })} />
        </View>
    );
}

const styles = StyleSheet.create({
    content: {
        ...screen.content,
        justifyContent: "center",
        flex: 1,
        gap: 24,
    },
    illustration: {
        alignSelf: "center",
        marginVertical: 24
    },
    codeContainer: {
        backgroundColor: colours.inputBackground,
        borderRadius: 16,
        paddingVertical: 16,
        paddingHorizontal: 24,
        alignItems: "center",
        justifyContent: "center",
    },
    codeText: {
        fontFamily: fonts.family.semiBold,
        fontSize: fonts.size.xxl,
        color: colours.light,
        letterSpacing: 3,
    },
    hint: {
        ...textStyles.inputText,
        color: colours.light,
        textAlign: "left",
        paddingTop: 24
    },
    visitHint: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
        paddingTop: 24,
    },
    visitHintText: {
        ...textStyles.inputText,
        color: colours.light,
        flex: 1,
    },
});
