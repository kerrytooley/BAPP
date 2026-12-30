import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Title } from "@components/Common/Titles";
import { SurveyorStackParamList } from "@navigators/SurveyorNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { screen } from "@theme/screen";
import React, { useMemo } from "react";
import { ScrollView, View } from "react-native";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { BatGrid } from "@components/Display/BatGrid";
import { bats } from "../../data/bats";
import { useSurveyService } from "@services/surveyServiceContext";
import { useActiveSurvey } from "@services/ActiveSurveyProvider";
import { CreateObservationInput, recentSpecies } from "@bapp/domain";
import { haptics } from "@services/haptics";
import { useAsyncAction } from "../../hooks/useAsyncAction";

type Nav = NativeStackNavigationProp<SurveyorStackParamList>;

export function SelectSpeciesPage(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const { surveyId, locationId, surveyorId } = useRoute<RouteProp<SurveyorStackParamList, 'SelectSpeciesScreen'>>().params;
    const service = useSurveyService();
    const { context } = useActiveSurvey();
    const recent = useMemo(
        () => recentSpecies(context?.observations ?? [], surveyorId, locationId),
        [context, surveyorId, locationId],
    );
    const addBat = useAsyncAction(async (species: string) => {
        try {
            const now = new Date();
            const newObservation = await service.addObservation({
                surveyId,
                locationId,
                surveyorId,
                species,
                firstSeenAt: now,
                lastSeenAt: now
            } as CreateObservationInput);

            console.log("Observation created:", newObservation.id);
            navigation.navigate("AddObservationScreen", {
                surveyId,
                observationId: newObservation.id,
                surveyorId,
                locationId
            });
        } catch (e) {
            console.error("Error creating observation", e);
            haptics.error();
        }
    }, { loadingMessage: "Adding bat…" });

    return (
        <View style={screen.justifyScreen}>
            <ScrollView style={screen.scroll} contentContainerStyle={screen.scrollContent} keyboardShouldPersistTaps="handled">
                <View style={{ width: "100%" }}>
                    <ScreenHeader navigation={navigation} />
                    <Title title="Add New Bat Type" subtitle="Tap species to continue" />
                </View>
                <View style={[screen.content, { marginTop: 16 }]} >
                    <BatGrid isLoading={addBat.pending} bats={bats} recent={recent} onPress={addBat.run} />
                </View>
            </ScrollView >
        </View>
    )
}
