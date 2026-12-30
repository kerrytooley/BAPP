import { ScreenHeader } from "@components/Common/ScreenHeader";
import { ButtonGroup } from "@components/Common/Button";
import { InputField } from "@components/Common/InputField";
import { Title } from "@components/Common/Titles";
import { SurveyorStackParamList } from "@navigators/SurveyorNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { screen } from "@theme/screen";
import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSurveyService } from "@services/surveyServiceContext";
import { useActiveSurvey } from "@services/ActiveSurveyProvider";
import { continueResumedSetup } from "@services/setupResume";
import { haptics } from "@services/haptics";
import { useAsyncAction } from "../../hooks/useAsyncAction";
import { EquipmentInformation, isBlank } from "@bapp/domain";


type Nav = NativeStackNavigationProp<SurveyorStackParamList>;

export function EquipmentDetailsScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const { surveyId, surveyorId, locationId, mode } = useRoute<RouteProp<SurveyorStackParamList, "EquipmentDetailsScreen">>().params;
    const service = useSurveyService();
    const { context } = useActiveSurvey();

    const [audioEquipmentLabel, setAudioEquipmentLabel] = useState<string>();
    const [videoEquipmentLabel, setVideoEquipmentLabel] = useState<string>();
    const [otherEquipmentInfo, setOtherEquipmentInfo] = useState<string>();

    const prefilled = useRef(false);

    // Returning to this step (resume/edit) shows what was saved before. Filled once
    // from the live context; later re-emits and anything already typed are kept.
    useEffect(() => {
        if (!mode || !context || prefilled.current) return;
        prefilled.current = true;
        const saved = context.locations.find((l) => l.id === locationId)?.equipmentInformation;
        if (!saved) return;
        setAudioEquipmentLabel((current) => current ?? saved.audioLabel);
        setVideoEquipmentLabel((current) => current ?? saved.videoLabel);
        setOtherEquipmentInfo((current) => current ?? saved.otherInfo);
    }, [mode, context, locationId]);

    const equipmentInformation: EquipmentInformation = {
        audioLabel: audioEquipmentLabel?.trim() ?? "",
        videoLabel: videoEquipmentLabel?.trim() ?? "",
        otherInfo: otherEquipmentInfo?.trim() ?? "",
    };
    const hasInput = Object.values(equipmentInformation).some((value) => !isBlank(value));

    const goNext = async () => {
        if (mode === "edit") {
            navigation.goBack();
            return;
        }
        if (mode === "resume") {
            try {
                await continueResumedSetup(service, navigation, surveyId, surveyorId, "equipmentDetails");
            } catch (e) {
                console.error('Unable to continue setup', e);
            }
            return;
        }
        navigation.navigate('SetupCompleteScreen', { surveyId, locationId, surveyorId });
    };

    const skip = useAsyncAction(goNext);

    const save = useAsyncAction(async () => {
        if (!hasInput) return;
        try {
            await service.updateLocation(surveyId, locationId, { equipmentInformation: equipmentInformation });
            console.log('Location updated with equipment information: ', equipmentInformation);
            await goNext();
        } catch (e) {
            console.error('Failed to save equipment information', e);
            haptics.error();
        }
    });

    return (
        <View style={screen.justifyScreen}>
            <View style={{ width: "100%" }}>
                <ScreenHeader navigation={navigation} />
                <Title title="Add Equipment Details" subtitle="Tell your survey admin which equipment you are using at your location." />
            </View>
            <View style={styles.content} >
                <InputField testID="audio-equipment-input" value={audioEquipmentLabel} fieldLabel="Audio Equipment Label" placeholderText="Input audio equipment label" onChangeText={setAudioEquipmentLabel} />
                <InputField testID="video-equipment-input" value={videoEquipmentLabel} fieldLabel="Video Equipment Label" placeholderText="Input video equipment label" onChangeText={setVideoEquipmentLabel} />
                <InputField testID="other-equipment-input" value={otherEquipmentInfo} fieldLabel="Other Equipment Information" placeholderText="Input any other equipment info" size="large" onChangeText={setOtherEquipmentInfo} />
            </View>
            <ButtonGroup
                variant="mixed"
                labels={mode === "edit" ? ["Save", "Cancel"] : ["Continue", "Skip"]}
                disabled={[!hasInput || skip.pending, save.pending]}
                loading={[save.pending, skip.pending]}
                onPress={[save.run, mode === "edit" ? () => navigation.goBack() : skip.run]}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    content: {
        ...screen.content,
        justifyContent: "flex-start",
        flex: 1,
        paddingTop: 16
    }
})