import React, { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { BatLoader } from '@components/Display/BatLoader';
import { colours } from '@theme/colours';
import { textStyles } from '@theme/fonts';

export interface LoadingOverlayProps {
    message: string;
}

/**
 * Full-screen loader shown during longer transitions (creating or joining a
 * survey, uploads). It blocks touches underneath so nothing is tapped twice.
 * Usually shown through `LoadingOverlayProvider` rather than directly.
 */
export function LoadingOverlay({ message }: LoadingOverlayProps): React.JSX.Element {
    useEffect(() => {
        AccessibilityInfo.announceForAccessibility(message);
    }, [message]);

    return (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(180)} style={styles.backdrop}>
            <View
                testID="loading-overlay"
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={message}
                accessibilityState={{ busy: true }}
                accessibilityLiveRegion="polite"
                accessibilityViewIsModal
                style={styles.card}
            >
                <BatLoader size={88} />
                <Text style={styles.message}>{message}</Text>
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        elevation: 1000,
    },
    card: {
        minWidth: 220,
        alignItems: 'center',
        gap: 16,
        paddingVertical: 28,
        paddingHorizontal: 32,
        borderRadius: 24,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: colours.buttonBorder,
        backgroundColor: colours.cardbackground,
    },
    message: {
        ...textStyles.subtitle,
        textAlign: 'center',
    },
});
