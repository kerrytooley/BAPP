import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, StyleSheet, Text, View } from "react-native";
import type { Coordinates } from "@bapp/domain";
import { ButtonGroup } from "@components/Common/Button";
import { MapPin } from "@components/Common/Icons";
import { colours } from "@theme/colours";
import { fonts, textStyles } from "@theme/fonts";
import { openingView, placementHint, type MapRegion, type MapView } from "@utils/sitePin";
import { SiteMap } from "./SiteMap";

export interface SitePinPickerProps {
    visible: boolean;
    pin: Coordinates | null;
    postcode: string;
    onSave: (pin: Coordinates) => void;
    onCancel: () => void;
}

const PIN_SIZE = 48;
// The icon's tip is 23/24 of the way down; this lifts it onto the centre of the map.
const PIN_LIFT = PIN_SIZE * (23 / 24 - 1 / 2);

export const SitePinPicker = ({ visible, onCancel, ...props }: SitePinPickerProps) => (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
        <Picker onCancel={onCancel} {...props} />
    </Modal>
);

/** The pin stays in the middle and the map moves beneath it, so a finger never covers the site. */
const Picker = ({ pin, postcode, onSave, onCancel }: Omit<SitePinPickerProps, "visible">) => {
    // Looked up before the map appears, so it never jumps while being moved.
    const [opening, setOpening] = useState<MapView | null>(null);
    const [region, setRegion] = useState<MapRegion | null>(null);

    useEffect(() => {
        let live = true;
        void openingView(pin, postcode).then((view) => { if (live) setOpening(view); });
        return () => { live = false; };
        // The form can't change while the map covers it.
    }, []);

    const hint = opening ? placementHint(opening, region) : "Finding the postcode…";

    return (
        <View style={styles.screen}>
            <Text style={styles.title}>Mark the site</Text>
            <View testID="site-map" style={styles.map}>
                {opening
                    ? <SiteMap opening={opening} onMove={setRegion} />
                    : <ActivityIndicator color={colours.light} />}
                {opening && (
                    <View style={styles.pin} pointerEvents="none">
                        <MapPin width={PIN_SIZE} color={colours.red} style={styles.pinIcon} />
                    </View>
                )}
            </View>
            <View style={styles.footer}>
                <Text testID="site-map-hint" accessibilityLiveRegion="polite" style={styles.hint}>{hint ?? "The pin marks the site."}</Text>
                <Text style={styles.note}>The map needs an internet connection. Without one, you can add the pin later.</Text>
                <ButtonGroup
                    variant="mixed"
                    labels={["Use this location", "Cancel"]}
                    disabled={[!!hint, false]}
                    onPress={[() => { if (region) onSave(region.centre); }, onCancel]}
                />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    screen: {
        flex: 1,
        backgroundColor: colours.dark,
        paddingTop: 60,
        paddingBottom: 48,
    },
    title: {
        ...textStyles.title,
        paddingHorizontal: 16,
        paddingBottom: 8,
    },
    map: {
        flex: 1,
        justifyContent: "center",
        overflow: "hidden",
        backgroundColor: colours.cardbackground,
    },
    pin: {
        ...StyleSheet.absoluteFill,
        alignItems: "center",
        justifyContent: "center",
    },
    pinIcon: {
        transform: [{ translateY: -PIN_LIFT }],
        textShadowColor: colours.dark,
        textShadowRadius: 4,
    },
    footer: {
        paddingHorizontal: 16,
        paddingTop: 16,
        gap: 8,
    },
    hint: {
        ...textStyles.subtitle,
    },
    note: {
        ...textStyles.inputText,
        fontSize: fonts.size.sm,
        color: colours.inputTitle,
        paddingBottom: 8,
    },
});
