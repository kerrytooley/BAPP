import { colours } from "@theme/colours";
import { fonts } from "@theme/fonts";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Upload as Export } from "@components/Common/Icons"
import { Share } from "react-native";
import { SkeletonBlock } from "@components/Display/Skeleton";

export interface CodeShareProps {
    value?: string;
    codeType?: 'admin' | 'surveyor';
}

export const shareSurveyCode = async (code: string | undefined, codeType: 'admin' | 'surveyor' = 'surveyor') => {
    try {
        const message = codeType === 'surveyor' ?
            `Join my survey! 🦇 \n\n` +
            `Download or open the BAPP app and join my survey as a surveyor. \n\n` +
            `Enter this code to join: ${code} \n\n` +
            `Download the BAPP app: https://example.com`
            : `Here is your BAPP admin code: ${code}`
        await Share.share({ message })
    } catch (e) {
        console.error("Failed to share code", e);
    }
}

export const CodeShare = ({
    value, codeType = 'surveyor'
}: CodeShareProps) => {

    return (
        <View style={styles.container}>
            {/* Keyed so the code mounts a fresh view: reusing the placeholder's
                left Android reporting it as "busy". */}
            {value ?
                <View key="code" style={styles.codeContainer}>
                    <Text testID="survey-code" accessibilityLabel={value} style={styles.codeText}>{value}</Text>
                </View>
                :
                // Code-shaped, so the code drops into place without the layout shifting.
                <View
                    key="code-placeholder"
                    testID="survey-code-skeleton"
                    accessible
                    accessibilityRole="progressbar"
                    accessibilityLabel="Generating code"
                    accessibilityState={{ busy: true }}
                    style={[styles.codeContainer, styles.codePlaceholder]}
                >
                    <SkeletonBlock width={CODE_PLACEHOLDER_WIDTH} height={fonts.size.xxl} />
                </View>
            }
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Share survey code"
                accessibilityState={{ disabled: !value }}
                disabled={!value}
                style={!value && styles.shareDisabled}
                onPress={() => shareSurveyCode(value, codeType)}>
                <Export width={36} />
            </TouchableOpacity>
        </View >
    );

}

const CODE_PLACEHOLDER_WIDTH = 168;

export const styles = StyleSheet.create({
    codePlaceholder: {
        paddingVertical: 24,
    },
    shareDisabled: {
        opacity: 0.4,
    },
    codeContainer: {
        backgroundColor: colours.inputBackground,
        borderRadius: 16,
        paddingVertical: 16,
        paddingHorizontal: 24,
        alignContent: "center",
        justifyContent: "center",
        width: "auto"
    },
    codeText: {
        fontFamily: fonts.family.semiBold,
        fontSize: fonts.size.xxl,
        color: colours.light,
        letterSpacing: 3
    },
    container: {
        width: "100%",
        height: 200,
        alignItems: "center",
        justifyContent: "center",
        gap: 24
    }
})