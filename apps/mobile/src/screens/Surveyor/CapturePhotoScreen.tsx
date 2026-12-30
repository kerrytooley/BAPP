import { ScreenHeader } from "@components/Common/ScreenHeader";
import { ButtonGroup } from "@components/Common/Button";
import { Title } from "@components/Common/Titles";
import { SurveyorStackParamList } from "@navigators/SurveyorNavigator";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { colours } from "@theme/colours";
import { screen } from "@theme/screen";
import * as Device from "expo-device";
import * as ImagePicker from "expo-image-picker";
import React, { useEffect, useState } from "react";
import { Image, ImageSourcePropType, LayoutChangeEvent, StyleSheet, Text, View } from "react-native";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { textStyles } from "@theme/fonts";
import { Rotate } from "@components/Common/Icons"
import { useSurveyService } from "@services/surveyServiceContext";
import { continueResumedSetup } from "@services/setupResume";
import { createImageBody, getAspectRatio } from "@utils/image";
import { haptics } from "@services/haptics";
import { useAsyncAction } from "../../hooks/useAsyncAction";

interface PageTitleProps {
    title: string,
    subtitle: string,
    exampleImage: ImageSourcePropType
}

type Nav = NativeStackNavigationProp<SurveyorStackParamList>;

const IMAGE_PROMPT_GAP = 48;

export function CapturePhotoScreen(): React.JSX.Element {
    const navigation = useNavigation<Nav>();
    const { surveyId, surveyorId, locationId, photoType, mode } = useRoute<RouteProp<SurveyorStackParamList, 'CapturePhotoScreen'>>().params;
    const service = useSurveyService();

    const [pageTitles, setPageTitles] = useState<PageTitleProps>();
    const [imageUri, setImageUri] = useState<string>();
    const [aspectRatio, setAspectRatio] = useState<number>();
    const [bodySize, setBodySize] = useState({ width: 0, height: 0 });
    const [promptHeight, setPromptHeight] = useState(0);

    useEffect(() => {
        const getPageType = () => {
            if (photoType === 'equipment') {
                setPageTitles({
                    title: 'Equipment Setup',
                    subtitle: 'Take a landscape photo of your equipment setup at your survey location.',
                    exampleImage: require("@assets/images/surveyorPhotos/EquipmentView.png"),

                } as PageTitleProps)
            } else {
                setPageTitles({
                    title: 'Front View of Property',
                    subtitle: 'Take a landscape photo of the property from your survey location.',
                    exampleImage: require("@assets/images/surveyorPhotos/FrontView.png")
                } as PageTitleProps)
            }

        }
        getPageType();
    }, [photoType])

    useEffect(() => {
        if (!imageUri) return;
        getAspectRatio(imageUri).then((ratio) =>
            setAspectRatio(Math.max(ratio, 1)));
    }, [imageUri])

    const pickFromLibrary = async () => {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) return;

        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsEditing: false,
            quality: 0.8,
            // iOS otherwise hands back HEIC, which has no on-device converter and never becomes ready.
            preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        });

        if (!result.canceled) {
            setImageUri(result.assets[0].uri);
            console.log('Image selected: ', result.assets[0].uri);
        }
    }

    const launchCamera = async () => {
        // Simulators have no real camera (newer ones show a blank virtual one),
        // so pick an existing photo instead.
        if (!Device.isDevice) {
            await pickFromLibrary();
            return;
        }
        try {
            const permission = await ImagePicker.requestCameraPermissionsAsync();
            if (!permission.granted) return;

            const result = await ImagePicker.launchCameraAsync({
                mediaTypes: ['images'],
                allowsEditing: false,
                quality: 0.8
            });

            if (!result.canceled) {
                setImageUri(result.assets[0].uri);
                console.log('Image captured: ', result.assets[0].uri);
            }
        } catch (error) {
            // A device without a usable camera can't launch it, so fall back
            // to picking an existing photo instead.
            console.warn('Camera unavailable, falling back to library:', error);
            await pickFromLibrary();
        }
    }

    const goNext = async () => {
        if (mode === 'resume') {
            try {
                await continueResumedSetup(service, navigation, surveyId, surveyorId, photoType === 'frontView' ? 'frontView' : 'equipmentPhoto');
            } catch (e) {
                console.error('Unable to continue setup', e);
            }
            return;
        }
        if (photoType === 'frontView') {
            navigation.push('CapturePhotoScreen', { surveyId, locationId, surveyorId, photoType: 'equipment' })
        } else {
            navigation.navigate('EquipmentDetailsScreen', { surveyId, locationId, surveyorId });
        }
    }

    const skip = useAsyncAction(goNext);

    const save = useAsyncAction(async () => {
        console.log('saveImage called with uri:', imageUri);
        try {
            const imageBody = await createImageBody(imageUri as string);
            const updatedLocation = await service.setLocationImage(surveyId, locationId, imageBody.fileName, imageBody.bytes, photoType);
            console.log('Image saved for ', pageTitles?.title, updatedLocation)
            await goNext();
        } catch (error) {
            console.error('saveImage failed:', error);
            haptics.error();
        }
    }, { loadingMessage: "Uploading photo…" });

    // Fit the image into the space left between the header and the buttons, so a
    // wide screen (iPad landscape) can't push the buttons off the bottom.
    const ratio = aspectRatio ?? 1.5;
    const maxImageHeight = Math.max(0, bodySize.height - promptHeight - IMAGE_PROMPT_GAP);
    const imageWidth = Math.min(bodySize.width, maxImageHeight * ratio);

    const onBodyLayout = (event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        setBodySize({ width, height });
    };

    return (
        <View style={screen.justifyScreen}>
            <View style={{ width: "100%" }} >
                <ScreenHeader navigation={navigation} />
                {pageTitles && <Title title={pageTitles.title} subtitle={pageTitles.subtitle} />}
            </View>
            <View style={styles.body} onLayout={onBodyLayout}>
                <View style={[styles.imageLayer, { width: imageWidth, aspectRatio: ratio }]} >
                    {(imageUri || pageTitles) &&
                        <Image source={imageUri ? { uri: imageUri } : pageTitles?.exampleImage} style={styles.image} resizeMode="cover" />
                    }
                </View>
                <View style={styles.rotatePrompt} onLayout={(e) => setPromptHeight(e.nativeEvent.layout.height)}>
                    <Text style={[textStyles.subtitle, { color: colours.placeholderText }]}>Rotate your device</Text>
                    <Rotate width={24} />
                </View>
            </View>
            {
                !imageUri &&
                <ButtonGroup variant="mixed" labels={["Take Photo", "Skip"]}
                    onPress={[() => launchCamera(), skip.run]}
                    disabled={[skip.pending, false]}
                    loading={[false, skip.pending]} />
            }
            {imageUri &&
                <ButtonGroup variant="mixed" labels={["Save photo and continue", "Retake photo"]}
                    onPress={[save.run, () => launchCamera()]}
                    disabled={[false, save.pending]}
                    loading={[save.pending, false]} />
            }
        </View>
    )
}

const styles = StyleSheet.create({
    body: {
        ...screen.content,
        flex: 1,
        minHeight: 0,
        justifyContent: "center",
        gap: IMAGE_PROMPT_GAP,
        marginVertical: 24,
    },
    imageLayer: {
        borderRadius: 24,
        overflow: "hidden",
    },
    image: {
        width: "100%",
        height: "100%",
        opacity: 0.8,
    },
    rotatePrompt: {
        alignItems: "center"
    }
})