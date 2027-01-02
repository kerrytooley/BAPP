import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Button } from "@components/Common/Button";
import { Card } from "@components/Common/Card";
import { Title } from "@components/Common/Titles";
import { RootStackParamList } from "@navigators/index";
import { AdminStackParamList } from "@navigators/AdminNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { CompositeNavigationProp, RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { screen } from "@theme/screen";
import { colours } from "@theme/colours";
import { textStyles } from "@theme/fonts";
import React, { Fragment, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSurveyService } from "@services/surveyServiceContext";
import { useActiveSurvey } from "@services/ActiveSurveyProvider";
import { useSurveyCodes } from "../../hooks/useSurveyCodes";
import { exportSurvey } from "@services/export/exportSurvey";
import { SurveyorStatus, SurveyStatus } from "@bapp/domain";
import { displayValue } from "@utils/displayValue";
import { formatDate, formatTime } from "@utils/dateTimeUtils";
import { getSetupRows, getSurveyorRows, ItemStatus, StatusRow, worstStatus } from "@utils/surveyStatus";
import { Expandable } from "@components/Common/Expandable";
import { StatusDot } from "@components/Common/StatusDot";
import { Upload as ShareIcon } from "@components/Common/Icons";
import { shareSurveyCode } from "@components/Interactive/CodeShare";
import { ConfirmModal } from "@components/Modals/ConfirmModal";
import { ConnectionRequiredError } from "@bapp/domain";
import { forgetRecentSurvey } from "@services/recentSurveys";
import { formatDeletionDate } from "@services/legal";
import { Skeleton } from "@components/Display/Skeleton";
import { adminVisitsOf, fullLabel, openFailedMessage, surveyLabel, visitLabel } from "@utils/visits";
import { useRecentSurveys } from "../../hooks/useRecentSurveys";
import { useOpenRecentSurvey } from "../../hooks/useOpenRecentSurvey";

type Nav = CompositeNavigationProp<
    NativeStackNavigationProp<AdminStackParamList>,
    NativeStackNavigationProp<RootStackParamList>
>;

const surveyStatusLabels: Record<SurveyStatus, string> = {
    draft: "Draft",
    active: "In progress",
    completed: "Completed",
};

const surveyorStatusLabels: Record<SurveyorStatus, string> = {
    pending: "Not started",
    confirmed: "Location confirmed",
    ready: "Survey started",
    done: "Survey ended",
};

const itemStatusLabels: Record<ItemStatus, string> = {
    complete: "Complete",
    incomplete: "Incomplete",
    missing: "Missing",
};

const setupEditScreens = {
    details: "CreateSurvey",
    boundary: "UploadRedLineBoundaryScreen",
    surveyors: "AddSurveyorScreen",
} as const;

export function SurveyStatusScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const { surveyId } = useRoute<RouteProp<AdminStackParamList, "SurveyStatusScreen">>().params;
    const service = useSurveyService();
    const { context: active } = useActiveSurvey();
    // Another visit opened on top of this screen takes over the active survey,
    // so keep this one's last copy to show until Back returns here.
    const held = useRef(active);
    if (active?.survey.id === surveyId) held.current = active;
    const context = held.current?.survey.id === surveyId ? held.current : null;
    const survey = context?.survey;
    const surveyorCode = useSurveyCodes(survey?.id, survey?.updatedAt.getTime()).codes?.surveyorCode;
    const surveyors = context?.surveyors;
    const [exporting, setExporting] = useState(false);
    const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
    const [deleteStage, setDeleteStage] = useState<"confirm" | "deleting" | null>(null);
    const isAdmin = !!survey && service.isAdmin(survey);
    const { surveys: recentSurveys } = useRecentSurveys();
    const visits = survey ? adminVisitsOf(survey, recentSurveys) : [];
    // Pushed, so Back returns to this visit.
    const { opening, failed, open, dismissFailure } = useOpenRecentSurvey((entry) =>
        navigation.push("SurveyStatusScreen", { surveyId: entry.surveyId }));

    const handleDelete = async () => {
        setDeleteStage("deleting");
        try {
            await service.deleteSurvey(surveyId);
            await forgetRecentSurvey(surveyId, "admin");
            await forgetRecentSurvey(surveyId, "surveyor");
            setDeleteStage(null);
            navigation.navigate("Welcome");
        } catch (e) {
            setDeleteStage(null);
            setNotice(e instanceof ConnectionRequiredError
                ? { title: "No connection", message: "Deleting a survey needs a connection, so it's removed for everyone at once. Try again when you have signal." }
                : { title: "Couldn't delete the survey", message: "Some of it may already be deleted. Please try again; anything left is deleted automatically." });
        }
    };

    const handleExport = async () => {
        setExporting(true);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        try {
            const { shared } = await exportSurvey(service, surveyId);
            if (!shared) {
                setNotice({ title: "Export ready", message: "Sharing isn't available on this device." });
            }
        } catch {
            setNotice({ title: "Export failed", message: "Could not build the survey export. Please try again." });
        } finally {
            setExporting(false);
        }
    };

    const doneCount = (surveyors ?? []).filter((s) => s.status === "done").length;
    const setupRows = context ? getSetupRows(context) : [];
    const timingRow = (key: string, label: string, value: string | null): StatusRow =>
        ({ key, label, status: value ? "complete" : "missing", detail: value ?? "Not set" });
    const timingRows = survey ? [
        timingRow("date", "Survey date", survey.date ? formatDate(survey.date) : null),
        timingRow("startTime", "Start time", survey.startTime ? formatTime(survey.startTime) : null),
        timingRow("sunsetTime", "Sunrise/sunset time", survey.sunsetTime ? formatTime(survey.sunsetTime) : null),
        timingRow("endTime", "End time", survey.endTime ? formatTime(survey.endTime) : null),
    ] : [];

    const editSetup = (key: string) => {
        const screenName = setupEditScreens[key as keyof typeof setupEditScreens];
        navigation.navigate(screenName, { surveyId, editing: true });
    };

    const renderRow = (row: StatusRow, onEdit?: () => void) => {
        const statusText = row.detail ?? itemStatusLabels[row.status];
        if (!onEdit) {
            return (
                <View key={row.key} style={styles.row}>
                    <Text style={styles.text}>{row.label}</Text>
                    <Text style={styles.subtext}>{statusText}</Text>
                </View>
            );
        }
        return (
            <View key={row.key} style={styles.row}>
                <View style={styles.rowText}>
                    <Text style={styles.text}>{row.label}</Text>
                    <Text style={styles.subtext}>{statusText}</Text>
                </View>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Edit ${row.label}`} hitSlop={8} onPress={onEdit}>
                    <Text style={styles.edit}>Edit</Text>
                </TouchableOpacity>
            </View>
        );
    };

    return (
        <View style={screen.justifyScreen}>
            <View style={{ width: "100%", paddingBottom: 8 }}>
                <ScreenHeader navigation={navigation} />
                <Title title="Survey Status" subtitle="Track each surveyor and export the survey report" />
            </View>
            <ScrollView style={screen.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
                <Card cardLabel="Survey">
                    <Text style={styles.text}>{String(displayValue(survey?.name))}{survey?.postcode ? ` - ${survey.postcode}` : ""}</Text>
                </Card>
                {survey &&
                    <Card cardLabel="Date & Time">
                        {timingRows.map((row) => renderRow(row, () => editSetup("details")))}
                    </Card>
                }
                {survey && isAdmin &&
                    <Card cardLabel="Visits">
                        {visits.map((visit) => {
                            const current = visit.surveyId === survey.id;
                            const label = visitLabel(visit, visits);
                            return (
                                <Fragment key={visit.surveyId}>
                                    <View style={styles.row}>
                                        <View style={styles.rowText}>
                                            <Text style={styles.text}>{label}</Text>
                                            {surveyLabel(visit) !== surveyLabel(survey) && <Text style={styles.subtext}>{surveyLabel(visit)}</Text>}
                                        </View>
                                        {current
                                            ? <Text style={styles.subtext}>This visit</Text>
                                            : <TouchableOpacity
                                                accessibilityRole="button"
                                                accessibilityLabel={`See visit ${fullLabel(visit, visits)}`}
                                                accessibilityState={{ disabled: !!opening, busy: opening?.surveyId === visit.surveyId }}
                                                disabled={!!opening}
                                                hitSlop={8}
                                                onPress={() => void open(visit)}
                                            >
                                                <Text style={styles.edit}>{opening?.surveyId === visit.surveyId ? "Opening…" : "See visit"}</Text>
                                            </TouchableOpacity>
                                        }
                                    </View>
                                    {current && visits.length > 1 && <View testID="visits-divider" style={styles.divider} />}
                                </Fragment>
                            );
                        })}
                        <Button size="medium" action="add" label="Add another visit" onPress={() => navigation.navigate("CreateSurvey", { visitOf: surveyId })} />
                        {visits.length > 1 &&
                            <Text style={styles.info}>Shows visits opened on this phone. To add one made by another admin, enter its admin code.</Text>
                        }
                    </Card>
                }
                <Card cardLabel="Overall Status">
                    <Text style={styles.text}>{survey ? surveyStatusLabels[survey.status] : "Loading…"}</Text>
                    {surveyors && (
                        <Text style={styles.subtext}>{doneCount} of {surveyors.length} surveyors completed</Text>
                    )}
                    {survey?.expiresAt && (
                        <Text style={styles.subtext}>Deleted automatically on {formatDeletionDate(survey.expiresAt)}</Text>
                    )}
                </Card>
                {surveyorCode &&
                    <Card cardLabel="Surveyor Code">
                        <View style={styles.row}>
                            <Text style={styles.code} accessibilityLabel={`Surveyor code ${surveyorCode}`}>{surveyorCode}</Text>
                            <TouchableOpacity
                                accessibilityRole="button"
                                accessibilityLabel="Share surveyor code"
                                hitSlop={12}
                                onPress={() => shareSurveyCode(surveyorCode, "surveyor")}
                            >
                                <ShareIcon width={24} height={24} />
                            </TouchableOpacity>
                        </View>
                    </Card>
                }
                <Text style={styles.header}>Survey setup:</Text>
                {!context &&
                    <Skeleton testID="setup-skeleton" accessibilityLabel="Loading survey setup" lines={1} lineHeight={56} />
                }
                {context &&
                    <Expandable
                        accessibilityLabel="Survey setup"
                        header={
                            <View style={styles.expandHeader}>
                                <StatusDot status={worstStatus(setupRows)} />
                                <Text style={styles.text}>Setup details</Text>
                            </View>
                        }
                    >
                        {setupRows.map((row) => renderRow(row, () => editSetup(row.key)))}
                    </Expandable>
                }
                <Text style={styles.header}>Surveyors:</Text>
                {!context &&
                    <Skeleton testID="surveyors-skeleton" accessibilityLabel="Loading surveyors" lines={2} lineHeight={56} />
                }
                {context && (surveyors ?? []).map((surveyor) => {
                    const rows = getSurveyorRows(context, surveyor.id);
                    const name = String(displayValue(surveyor.name));
                    return (
                        <Expandable
                            key={surveyor.id}
                            accessibilityLabel={surveyor.isLead ? `Lead Surveyor: ${name}` : name}
                            header={
                                <View style={styles.expandHeader}>
                                    <StatusDot status={worstStatus(rows)} />
                                    <View style={styles.rowText}>
                                        <Text style={styles.text}>{surveyor.isLead ? `Lead Surveyor: ${name}` : name}</Text>
                                        <Text style={styles.subtext}>{surveyorStatusLabels[surveyor.status]}</Text>
                                    </View>
                                </View>
                            }
                        >
                            {surveyor.status === "done" &&
                                <Button
                                    size="medium"
                                    action="right arrow"
                                    label="See surveyor results"
                                    style={styles.resultsButton}
                                    onPress={() => navigation.navigate("SurveyorResultsScreen", {
                                        surveyId,
                                        surveyorId: surveyor.id,
                                        locationId: surveyor.locationId ?? "",
                                        viewOnly: true,
                                    })}
                                />
                            }
                            {rows.map((row) => renderRow(row))}
                        </Expandable>
                    );
                })}
                {context && (surveyors ?? []).length > 0 &&
                    <Button
                        size="medium"
                        action="right arrow"
                        label="Join survey as surveyor"
                        onPress={() => navigation.navigate("Surveyor", {
                            screen: "SelectSurveyorScreen",
                            params: { surveyId },
                        })}
                    />
                }
                <Text style={styles.expiryNote}>Surveys are deleted automatically. Export your report before then to keep a copy.</Text>
                {isAdmin &&
                    <TouchableOpacity testID="delete-survey" accessibilityRole="button" accessibilityLabel="Delete survey" hitSlop={8} onPress={() => setDeleteStage("confirm")}>
                        <Text style={styles.delete}>Delete survey</Text>
                    </TouchableOpacity>
                }
            </ScrollView>
            <Button variant="light" label={exporting ? "Exporting…" : "Export & Share Survey Report"} loading={exporting} onPress={handleExport} />
            <ConfirmModal
                visible={deleteStage !== null}
                destructive
                loading={deleteStage === "deleting"}
                title={deleteStage === "deleting" ? "Deleting survey…" : "Delete this survey?"}
                message={deleteStage === "deleting" ? undefined : `It's deleted for everyone: you and every surveyor lose it, with its photos and observations. This can't be undone. Export the report first if you want a copy.${visits.length > 1 ? " Other visits to this site aren't deleted." : ""}`}
                confirmLabel="Delete"
                onConfirm={() => void handleDelete()}
                onCancel={() => setDeleteStage(null)}
            />
            <ConfirmModal
                visible={failed !== null}
                title="Couldn't open the visit"
                message={failed ? openFailedMessage(failed, visits) : undefined}
                confirmLabel="OK"
                onConfirm={dismissFailure}
            />
            <ConfirmModal
                visible={exporting || !!notice}
                loading={exporting}
                title={exporting ? "Generating export…" : notice?.title ?? ""}
                message={exporting ? "This can take a moment for large surveys." : notice?.message}
                confirmLabel="OK"
                onConfirm={() => setNotice(null)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    scrollContent: {
        ...screen.scrollContent,
        paddingVertical: 24,
        gap: 16,
    },
    delete: {
        ...textStyles.inputText,
        color: colours.red,
        textAlign: "center",
        paddingVertical: 8,
    },
    text: {
        ...textStyles.inputText,
        color: colours.light,
    },
    subtext: {
        ...textStyles.inputText,
        color: colours.light,
        opacity: 0.7,
    },
    info: {
        ...textStyles.info,
    },
    divider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: colours.inputBorder,
    },
    code: {
        ...textStyles.title,
        color: colours.light,
        letterSpacing: 3,
    },
    expiryNote: {
        ...textStyles.inputText,
        color: colours.placeholderText,
        textAlign: "center",
        width: "100%",
        paddingTop: 8,
    },
    header: {
        ...textStyles.inputTitleText,
        textAlign: "left",
        width: "100%",
    },
    expandHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    row: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 8,
        gap: 12,
    },
    rowText: {
        flex: 1,
        gap: 2,
    },
    resultsButton: {
        marginTop: 8,
        marginBottom: 8,
    },
    edit: {
        ...textStyles.buttonLabel,
        color: colours.light,
        textDecorationLine: "underline",
    },
});
