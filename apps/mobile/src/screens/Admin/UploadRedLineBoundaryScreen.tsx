import { ScreenHeader } from "@components/Common/ScreenHeader";
import { ButtonGroup } from "@components/Common/Button";
import { AdminStackParamList } from "@navigators/AdminNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { screen } from "@theme/screen"
import { colours } from "@theme/colours";
import { textStyles } from "@theme/fonts";
import React, { useEffect, useState } from "react"
import { Text, View, StyleSheet } from "react-native"
import { useSurveyService } from "@services/surveyServiceContext";
import { Title } from "@components/Common/Titles";
import { DocumentUpload } from "@components/Interactive/DocumentUpload";
import { createImageBody } from "@utils/image";
import { ConfirmModal } from "@components/Modals/ConfirmModal";
import { haptics } from "@services/haptics";
import { useAsyncAction } from "../../hooks/useAsyncAction";

type Nav = NativeStackNavigationProp<AdminStackParamList>;

export function UploadRedLineBoundaryScreen(): React.JSX.Element {
    const service = useSurveyService();
    const { surveyId, editing = false, visit } = useRoute<RouteProp<AdminStackParamList, 'UploadRedLineBoundaryScreen'>>().params;
    const navigation = useNavigation<Nav>();
    const [imageUri, setImageUri] = useState<string | undefined>();
    const [existingUri, setExistingUri] = useState<string | undefined>();
    const copied = visit?.boundaryCopied === true;
    const [uploadFailed, setUploadFailed] = useState(false);

    useEffect(() => {
        if (!editing && !copied) return;
        service.getBoundaryImage(surveyId)
            .then((result) => { if (result.status === 'ready') setExistingUri(result.url); })
            .catch((e) => console.error("Failed to fetch boundary image", e));
    }, [editing, copied, service, surveyId]);

    const goNext = () => editing
        ? navigation.popTo('SurveyStatusScreen', { surveyId })
        : navigation.navigate('AddSurveyorScreen', { surveyId, ...(visit && { visit }) });

    const upload = useAsyncAction(async () => {
        try {
            // Continue is only enabled once an image has been selected, or copied from the earlier visit.
            const imageBody = await createImageBody(imageUri as string);
            await service.setBoundaryImage(surveyId, imageBody.fileName, imageBody.bytes);
            console.log('Red line boundary uploaded:', imageBody.fileName);
            goNext();
        } catch (e) {
            console.log("Error uploading red line boundary: ", e)
            haptics.error();
            setUploadFailed(true);
        }
    }, { loadingMessage: editing ? "Saving boundary…" : "Uploading boundary…" });

    const subtitle = () => {
        if (!visit) return "Upload an image of the red line boundary of the property";
        return copied
            ? "This is the boundary from the earlier visit. Continue to keep it, or choose another image."
            : "There was no boundary to copy from the earlier visit. Upload an image of the red line boundary of the property.";
    };

    const handleSkip = async () => {
        console.log('Skipped red line boundary upload');
        goNext();
    }

    return (
        <View style={screen.justifyScreen}>
            <View>
                <ScreenHeader navigation={navigation} />
                <Title title={editing ? "Edit Red Line Boundary" : "Upload Red Line Boundary"} subtitle={subtitle()} />
            </View>
            <View style={styles.content} >
                <DocumentUpload value={imageUri ?? existingUri} onChange={setImageUri} />
                {copied && imageUri &&
                    <Text style={styles.note}>Surveyor positions are kept from the earlier visit. Check them against this image on the next screen.</Text>
                }
            </View>
            <ButtonGroup labels={editing ? ["Save", "Cancel"] : ["Continue", "Skip"]}
                onPress={[copied && !imageUri ? goNext : upload.run, handleSkip]}
                disabled={[!imageUri && !copied, upload.pending]}
                loading={[upload.pending, false]}
                variant={"mixed"} />
            <ConfirmModal
                visible={uploadFailed}
                title="Upload failed"
                message="We couldn't save your red line boundary. Please try again or choose a different image."
                confirmLabel="OK"
                onConfirm={() => setUploadFailed(false)}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    content: {
        ...screen.content,
        flex: 1,
        gap: 24,
        justifyContent: "center"
    },
    note: {
        ...textStyles.info,
        color: colours.light,
    },

})