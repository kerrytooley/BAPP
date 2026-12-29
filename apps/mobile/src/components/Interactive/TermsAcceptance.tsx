import React from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { colours } from "@theme/colours";
import { textStyles } from "@theme/fonts";
import { PRIVACY_URL, TERMS_URL } from "@services/legal";

interface Props {
    accepted: boolean;
    onChange: (accepted: boolean) => void;
}

/** "I agree to the terms" for survey admins, with links to the terms and privacy notice. */
export function TermsAcceptance({ accepted, onChange }: Props): React.JSX.Element {
    return (
        <View style={styles.row}>
            <Pressable
                testID="terms-checkbox"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: accepted }}
                accessibilityLabel="I agree to the terms"
                hitSlop={12}
                onPress={() => onChange(!accepted)}
                style={[styles.box, accepted && styles.checked]}
            >
                {accepted && <Text style={styles.tick}>✓</Text>}
            </Pressable>
            <Text style={styles.text}>
                I agree to the{" "}
                <Text style={styles.link} accessibilityRole="link" onPress={() => void Linking.openURL(TERMS_URL)}>terms</Text>
                {" "}and have read the{" "}
                <Text style={styles.link} accessibilityRole="link" onPress={() => void Linking.openURL(PRIVACY_URL)}>privacy notice</Text>.
                {" "}As the survey's admin, you decide who joins it; BAPP stores it for you and deletes it automatically.
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flexDirection: "row", gap: 12, alignItems: "flex-start", width: "100%", paddingVertical: 12 },
    box: {
        width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colours.inputBorder,
        alignItems: "center", justifyContent: "center",
    },
    checked: { backgroundColor: colours.light, borderColor: colours.light },
    tick: { color: colours.dark, fontWeight: "700" },
    text: { ...textStyles.inputText, color: colours.light, flex: 1 },
    link: { textDecorationLine: "underline" },
});
