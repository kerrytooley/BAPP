import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Button } from "@components/Common/Button";
import { RootStackParamList } from "@navigators/index";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { CompositeNavigationProp, RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { screen } from "@theme/screen";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { formatDeletionDate } from "@services/legal";
import { colours } from "@theme/colours";
import { textStyles } from "@theme/fonts";
import { Title } from "@components/Common/Titles";
import { CodeShare } from "@components/Interactive/CodeShare";
import { InfoTooltip } from "@components/Common/InfoTooltip";
import { AdminStackParamList } from "@navigators/AdminNavigator";
import { useActiveSurvey } from "@services/ActiveSurveyProvider";
import { useSurveyCodes } from "../../hooks/useSurveyCodes";
import SurveyorIllustration from "@assets/illustrations/surveyors.svg"

type Nav = CompositeNavigationProp<
    NativeStackNavigationProp<AdminStackParamList>,
    NativeStackNavigationProp<RootStackParamList>
>;

export function ShareCodeScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const { context } = useActiveSurvey();
    const { visit } = useRoute<RouteProp<AdminStackParamList, "ShareCodeScreen">>().params;
    const surveyorCode = useSurveyCodes(context?.survey.id, context?.survey.updatedAt.getTime()).codes?.surveyorCode;

    // Data handling is the admin's to agree to; surveyors just join and survey.
    const dataNotices = [
        "Surveyors who join add their name and observations to this survey, which you and they can see.",
        context?.survey.expiresAt
            ? `All data from this survey will be deleted on ${formatDeletionDate(context.survey.expiresAt)}. Download the report before then to keep a copy.`
            : "Surveys are deleted automatically. Download the report to keep a copy.",
    ];

    return (
        <View style={screen.justifyScreen} >
            <View style={{ width: "100%" }} >
                <View style={styles.header}>
                    <ScreenHeader navigation={navigation} />
                </View>
                <SurveyorIllustration width={180} height={180} style={styles.illustration} />
                <Title title="Share Your Survey Code" subtitle="Share this surveyor code with your team to invite them to the survey." />
            </View>
            <View style={styles.content} >
                <CodeShare value={surveyorCode} codeType='surveyor' />
                {visit
                    ? <View style={styles.visitNotice}>
                        <Text style={[styles.notice, styles.visitNoticeText]}>Surveyors from the earlier visit will need this new code to join this one.</Text>
                        <InfoTooltip title="About survey data" paragraphs={dataNotices} />
                    </View>
                    : dataNotices.map((notice) => <Text key={notice} style={styles.notice}>{notice}</Text>)
                }
            </View>
            <Button label="Return Home" variant="light" onPress={() => navigation.navigate("Welcome")} />
        </View>
    )
}

const styles = StyleSheet.create({
    header: {
        flexDirection: "row",
        width: "100%",
        justifyContent: "space-between",
        alignItems: "center"
    },
    content: {
        ...screen.content,
        justifyContent: "center",
        flex: 1
    },
    illustration: {
        alignSelf: "center",
        marginVertical: 24
    },
    notice: {
        ...textStyles.info,
        color: colours.light,
    },
    visitNotice: {
        width: "100%",
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
    },
    visitNoticeText: {
        flex: 1,
    },
})