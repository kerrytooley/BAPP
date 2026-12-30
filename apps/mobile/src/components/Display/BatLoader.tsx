import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { StyleSheet, View } from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withRepeat,
    withSequence,
    withTiming,
} from 'react-native-reanimated';
import BatIllustration from '@assets/illustrations/bat.svg';
import { colours } from '@theme/colours';

const BAT_ASPECT = 166 / 242;
const easing = Easing.inOut(Easing.quad);

export interface BatLoaderProps {
    /** Width of the bat; the glow ring scales with it. */
    size?: number;
    style?: StyleProp<ViewStyle>;
    testID?: string;
}

/**
 * The app's loading mark: a bat flapping and gliding over a soft sonar pulse.
 * With the OS "Reduce Motion" setting on, it holds still.
 */
export function BatLoader({ size = 96, style, testID = 'bat-loader' }: BatLoaderProps): React.JSX.Element {
    const reduceMotion = useReducedMotion();
    const flap = useSharedValue(1);
    const glide = useSharedValue(0);
    const pulse = useSharedValue(0);

    useEffect(() => {
        if (reduceMotion) return undefined;
        flap.value = withRepeat(
            withSequence(withTiming(0.55, { duration: 170, easing }), withTiming(1, { duration: 230, easing })),
            -1,
        );
        glide.value = withRepeat(withTiming(-size * 0.08, { duration: 800, easing }), -1, true);
        pulse.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), -1);
        return () => {
            cancelAnimation(flap);
            cancelAnimation(glide);
            cancelAnimation(pulse);
        };
    }, [reduceMotion, size, flap, glide, pulse]);

    const batStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: glide.value }, { scaleY: flap.value }],
    }));
    const pulseStyle = useAnimatedStyle(() => ({
        opacity: 0.35 * (1 - pulse.value),
        transform: [{ scale: 0.6 + pulse.value * 0.6 }],
    }));

    const ring = size * 1.4;
    return (
        <View testID={testID} style={[styles.container, { width: ring, height: ring }, style]} importantForAccessibility="no-hide-descendants">
            {!reduceMotion && (
                <Animated.View style={[styles.pulse, { width: ring, height: ring, borderRadius: ring / 2 }, pulseStyle]} />
            )}
            <Animated.View style={batStyle}>
                <BatIllustration width={size} height={size * BAT_ASPECT} />
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    pulse: {
        position: 'absolute',
        borderWidth: 2,
        borderColor: colours.light,
    },
});
