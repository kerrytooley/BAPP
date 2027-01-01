import React, { useState } from "react";
import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { useActionSheet } from "@expo/react-native-action-sheet";
import type { Survey } from "@bapp/domain";
import { Button } from "@components/Common/Button";
import { ConfirmModal } from "@components/Modals/ConfirmModal";
import { fonts, textStyles } from "@theme/fonts";
import { destinationOf, directionsUrl, geoUrl, INSTALLED_CHECKS, type MapsApp } from "@utils/directions";

async function installedApps(): Promise<MapsApp[]> {
    const found = await Promise.all(INSTALLED_CHECKS.map(({ url }) => Linking.canOpenURL(url).catch(() => false)));
    return ["Apple Maps", ...INSTALLED_CHECKS.filter((_, i) => found[i]).map(({ app }) => app)];
}

export interface DirectionsButtonProps {
    survey: Pick<Survey, "sitePin" | "postcode">;
}

/** Opens the user's maps app at the survey site. Shows nothing for a survey with no pin or postcode. */
export function DirectionsButton({ survey }: DirectionsButtonProps): React.JSX.Element | null {
    const { showActionSheetWithOptions } = useActionSheet();
    const [failed, setFailed] = useState(false);
    const destination = destinationOf(survey);
    if (!destination) return null;

    /** Opens the first link that works. */
    const open = async (...urls: string[]) => {
        for (const url of urls) {
            try {
                await Linking.openURL(url);
                return;
            } catch {
                // Not logged: the error includes the link, and so the site's location.
            }
        }
        setFailed(true);
    };

    const handlePress = async () => {
        if (Platform.OS === "android") {
            await open(geoUrl(destination), directionsUrl("Google Maps", destination));
            return;
        }
        const apps = await installedApps();
        if (apps.length === 1) {
            await open(directionsUrl(apps[0], destination));
            return;
        }
        showActionSheetWithOptions(
            { title: "Get directions with", options: [...apps, "Cancel"], cancelButtonIndex: apps.length },
            (index) => {
                const app = index === undefined ? undefined : apps[index];
                if (app) void open(directionsUrl(app, destination));
            },
        );
    };

    return (
        <View style={styles.container}>
            <Button size="medium" action="location" label="Directions" onPress={() => void handlePress()} />
            {"postcode" in destination &&
                <Text style={styles.note}>Goes to the postcode, not the exact site.</Text>
            }
            <ConfirmModal
                visible={failed}
                title="Couldn't open maps"
                message="Check that you have a maps app installed, then try again."
                confirmLabel="OK"
                onConfirm={() => setFailed(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        width: "100%",
        gap: 8,
    },
    note: {
        ...textStyles.subtitle,
        fontSize: fonts.size.sm,
        lineHeight: 20,
        opacity: 0.7,
        textAlign: "center",
    },
});
