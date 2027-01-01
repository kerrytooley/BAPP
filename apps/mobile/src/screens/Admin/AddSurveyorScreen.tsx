import { ScreenHeader } from "@components/Common/ScreenHeader";
import { ButtonGroup, InlineButton } from "@components/Common/Button";
import { SurveyorCard } from "@components/SurveyorCard";
import { Title } from "@components/Common/Titles";
import { screen } from "@theme/screen";
import { ScrollView, StyleSheet, View } from "react-native";
import React, { useEffect, useRef, useState } from "react";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { AdminStackParamList } from "@navigators/AdminNavigator";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { useSurveyService } from "@services/surveyServiceContext";
import { useActiveSurvey } from "@services/ActiveSurveyProvider";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { BoundaryPosition, Surveyor, type ImageResult } from "@bapp/domain";
import { AddLocationBottomSheet } from "@components/BottomSheets/AddLocationBottomSheet";
import { ConfirmModal } from "@components/Modals/ConfirmModal";
import { Skeleton } from "@components/Display/Skeleton";
import { haptics } from "@services/haptics";
import { useAsyncAction } from "../../hooks/useAsyncAction";

type Nav = NativeStackNavigationProp<AdminStackParamList>;

export function AddSurveyorScreen(): React.JSX.Element {
    const { surveyId, editing = false, visit } = useRoute<RouteProp<AdminStackParamList, 'AddSurveyorScreen'>>().params;
    const service = useSurveyService();
    const navigation = useNavigation<Nav>();
    const { context } = useActiveSurvey();

    const surveyors = context?.surveyors ?? [];
    const locations = context?.locations ?? [];

    const [activeSurveyorId, setActiveSurveyorId] = useState<string | null>(null);
    const [boundaryImageUrl, setBoundaryImageUrl] = useState<string | null>(null);
    const [boundaryStatus, setBoundaryStatus] = useState<ImageResult["status"]>("none");
    const [showBoundaryRequired, setShowBoundaryRequired] = useState(false);
    const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});
    const sheetRef = useRef<BottomSheetModal>(null);
    const leadCreated = useRef(false);

    useEffect(() => {
        if (!context || leadCreated.current) return;
        if (context.surveyors.length === 0) {
            leadCreated.current = true;
            service.ensureLeadSurveyor(surveyId)
                .catch((e) => console.error("Failed to create lead surveyor", e));
        }
    }, [context, service, surveyId]);

    const boundary = context?.survey.boundary;
    const boundaryKey = boundary ? `${boundary.sourceRef}|${boundary.renderRef}|${boundary.status}` : null;

    useEffect(() => {
        let cancelled = false;
        service.getBoundaryImage(surveyId)
            .then((result) => {
                if (cancelled) return;
                setBoundaryStatus(result.status);
                setBoundaryImageUrl(result.status === 'ready' ? result.url : null);
            })
            .catch((e) => console.error("Failed to fetch boundary image", e));
        return () => { cancelled = true; };
    }, [service, surveyId, boundaryKey]);

    const displayName = (surveyor: Surveyor) =>
        nameDrafts[surveyor.id] ?? surveyor.name ?? "";

    // set selected surveyor when tapping between cards
    const activeSurveyor = surveyors.find((surveyor) => surveyor.id === activeSurveyorId);
    const activePosition = locations.find((location) => location.id === activeSurveyor?.locationId)?.boundaryPosition ?? null;

    const openLocationSheet = (surveyorId: string) => {
        setActiveSurveyorId(surveyorId);
        sheetRef.current?.present();
    };

    // add, remove and save actions 
    const addSurveyor = useAsyncAction(async () => {
        try {
            const newSurveyor = await service.addSurveyor(surveyId, { name: "", isLead: false });
            console.log('Surveyor added:', newSurveyor);
        } catch (e) {
            console.log("Error adding surveyor", e);
            haptics.error();
        }
    });

    // Someone who has started may have recorded observations, which stay; say so first.
    const [confirmRemove, setConfirmRemove] = useState<Surveyor | null>(null);
    const requestRemove = (surveyor: Surveyor) => {
        if (surveyor.status === "pending") void removeSurveyor(surveyor.id);
        else setConfirmRemove(surveyor);
    };

    const removeSurveyor = async (id: string) => {
        const locationId = surveyors.find((s) => s.id === id)?.locationId ?? null;
        const outcome = await service.removeSurveyor(surveyId, id);
        console.log('Surveyor removed:', id);
        // An anonymised surveyor's observations still point at their location.
        if (locationId && outcome !== "anonymised") {
            try {
                await service.removeLocation(surveyId, locationId);
                console.log('Surveyor location removed:', locationId);
            } catch (e) {
                console.log("Error removing surveyor location", e);
            }
        }
    };

    const updateName = (id: string, name: string) => {
        setNameDrafts((prev) => ({ ...prev, [id]: name }));
    }

    const saveLocation = useAsyncAction(async (position: BoundaryPosition) => {
        const surveyor = surveyors.find((s) => s.id === activeSurveyorId);
        if (!surveyor) return;

        try {
            if (surveyor.locationId) {
                const updatedLocation = await service.updateLocation(surveyId, surveyor.locationId, { boundaryPosition: position });
                console.log('Surveyor location updated:', updatedLocation);
            } else {
                const location = await service.addLocation(surveyId, { boundaryPosition: position });
                await service.updateSurveyor(surveyId, surveyor.id, { locationId: location.id });
                console.log('Surveyor location saved:', location);
            }
        } catch (e) {
            console.log("Error saving surveyor location", e);
            haptics.error();
        } finally {
            sheetRef.current?.dismiss();
        }
    }, { loadingMessage: "Saving location…" });


    // continue checks
    const isLead = (surveyor: Surveyor) => surveyor.isLead
    const leadSurveyor = surveyors.find((surveyor) => surveyor.isLead);
    const canContinue = (leadSurveyor ? displayName(leadSurveyor) : "").trim().length > 0;

    const isUnnamed = (s: Surveyor) => !s.isLead && displayName(s).trim() === "";
    const unnamedPositions = surveyors.filter((s) => isUnnamed(s) && s.locationId);
    const [confirmUnnamed, setConfirmUnnamed] = useState(false);

    const saveSurveyors = useAsyncAction(async (removeUnnamed: boolean) => {
        const isBlank = (s: Surveyor) => isUnnamed(s) && (removeUnnamed || !s.locationId);
        const blank = surveyors.filter(isBlank);
        const remaining = surveyors.filter((s) => !isBlank(s));

        try {
            await Promise.all(blank.map((s) => removeSurveyor(s.id)));
            if (blank.length) console.log('Removed blank surveyors:', blank.map((s) => s.id));
            const saved = await Promise.all(remaining.map((s) => service.updateSurveyor(surveyId, s.id, { name: displayName(s).trim() })));
            console.log('Surveyor names saved:', saved);

            goNext();
        } catch (e) {
            console.log("Error saving surveyors", e);
            haptics.error();
        }
    }, { loadingMessage: "Saving surveyors…" });

    // Positions copied from the earlier visit, which surveyors would see without a name.
    const continueOrAsk = () => {
        if (visit && unnamedPositions.length > 0) setConfirmUnnamed(true);
        else void saveSurveyors.run(false);
    };

    const goNext = () => editing
        ? navigation.popTo('SurveyStatusScreen', { surveyId })
        : navigation.navigate('ReviewSurveyDetailsScreen', { surveyId, ...(visit && { visit }) });


    return (
        <View style={screen.justifyScreen}>
            <View style={{ width: "100%" }}>
                <ScreenHeader navigation={navigation} />
            </View>
            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
                <Title
                    title={editing ? "Edit Surveyors" : "Add Surveyors"}
                    subtitle={editing
                        ? "Names are saved when you press Save. Added surveyors, removals and locations are saved straight away."
                        : visit?.boundaryCopied
                            ? "Positions are copied from the earlier visit. Name who's coming this time. You can move, add or remove anyone."
                            : "Add the name and site location of each surveyor for this survey"}
                />
                <View style={styles.content} >
                    {!context &&
                        <Skeleton testID="surveyors-skeleton" accessibilityLabel="Loading surveyors" lines={3} lineHeight={56} />
                    }
                    {surveyors.map((surveyor) => (
                        <SurveyorCard
                            key={surveyor.id}
                            isLead={isLead(surveyor)}
                            testID={isLead(surveyor) ? "lead-surveyor-name-input" : "surveyor-name-input"}
                            name={displayName(surveyor)}
                            onChangeName={(text) => updateName(surveyor.id, text)}
                            onAddLocation={() => openLocationSheet(surveyor.id)}
                            canAddLocation={!!boundaryImageUrl}
                            onLocationUnavailable={() => setShowBoundaryRequired(true)}
                            onClose={() => requestRemove(surveyor)}
                            hasLocation={surveyor.locationId != null}
                        />
                    ))}
                    <InlineButton label="Add More Surveyors" loading={addSurveyor.pending} onPress={addSurveyor.run} />
                </View>
                <ButtonGroup
                    variant="mixed"
                    labels={editing ? ['Save', 'Cancel'] : ['Continue', 'Skip']}
                    disabled={[!canContinue, saveSurveyors.pending]}
                    loading={[saveSurveyors.pending, false]}
                    onPress={[
                        continueOrAsk,
                        goNext
                    ]}
                />
                <AddLocationBottomSheet
                    ref={sheetRef}
                    boundaryImageUri={boundaryImageUrl}
                    isEditing={activeSurveyor?.locationId != null}
                    initialPosition={activePosition}
                    onChange={saveLocation.run}
                />
            </ScrollView>
            <ConfirmModal
                visible={showBoundaryRequired}
                title={boundaryStatus === "processing" ? "Red line boundary still processing" : "Red line boundary needed"}
                message={
                    boundaryStatus === "processing" ? "Your red line boundary is still being prepared. Try again in a moment."
                        : boundaryStatus === "failed" ? "Your red line boundary couldn't be processed. Go back and upload it again as a PNG or JPEG image."
                            : "Upload a red line boundary to add surveyor locations."
                }
                confirmLabel="OK"
                onConfirm={() => setShowBoundaryRequired(false)}
            />
            <ConfirmModal
                visible={confirmUnnamed}
                title="Remove unnamed surveyors?"
                message={unnamedPositions.length === 1
                    ? "1 position from the earlier visit has no surveyor's name. Remove it, or go back and add a name."
                    : `${unnamedPositions.length} positions from the earlier visit have no surveyor's name. Remove them, or go back and add names.`}
                confirmLabel="Remove and continue"
                cancelLabel="Go back"
                destructive
                onConfirm={() => {
                    setConfirmUnnamed(false);
                    void saveSurveyors.run(true);
                }}
                onCancel={() => setConfirmUnnamed(false)}
            />
            <ConfirmModal
                visible={confirmRemove !== null}
                title={`Remove ${confirmRemove?.name?.trim() || "this surveyor"}?`}
                message="Their name is removed from this survey. Any observations they've recorded stay in the survey and its report."
                confirmLabel="Remove"
                cancelLabel="Cancel"
                destructive
                onConfirm={() => {
                    const target = confirmRemove;
                    setConfirmRemove(null);
                    if (target) void removeSurveyor(target.id);
                }}
                onCancel={() => setConfirmRemove(null)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    scroll: {
        width: '100%',
        flex: 1,
    },
    scrollContent: {
        flexGrow: 1,
        paddingBottom: 24,
    },
    content: {
        ...screen.content,
        flexGrow: 1,
        gap: 16,
        justifyContent: 'flex-start',
        paddingVertical: 24,
    }
})
