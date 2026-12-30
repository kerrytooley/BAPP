import React, { useEffect } from 'react';
import type { DimensionValue, StyleProp, ViewStyle } from 'react-native';
import { StyleSheet, View } from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withRepeat,
    withTiming,
} from 'react-native-reanimated';
import { colours } from '@theme/colours';

export interface SkeletonBlockProps {
    width?: DimensionValue;
    height?: DimensionValue;
    radius?: number;
    style?: StyleProp<ViewStyle>;
}

/** A softly pulsing placeholder in the shape of content that is still loading. Holds still with Reduce Motion on. */
export function SkeletonBlock({ width = '100%', height = 16, radius = 8, style }: SkeletonBlockProps): React.JSX.Element {
    const reduceMotion = useReducedMotion();
    const shimmer = useSharedValue(0);

    useEffect(() => {
        if (reduceMotion) return undefined;
        shimmer.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
        return () => cancelAnimation(shimmer);
    }, [reduceMotion, shimmer]);

    const animatedStyle = useAnimatedStyle(() => ({ opacity: 0.5 + shimmer.value * 0.5 }));

    return <Animated.View style={[styles.block, { width, height, borderRadius: radius }, animatedStyle, style]} />;
}

export interface SkeletonProps {
    /** Number of text-line placeholders. */
    lines?: number;
    lineHeight?: number;
    /** Lines are centred rather than left-aligned. */
    centred?: boolean;
    style?: StyleProp<ViewStyle>;
    testID?: string;
    /** Read out by screen readers in place of the missing content. */
    accessibilityLabel?: string;
}

/** Lines of placeholder text; the last line is shorter so it reads as a paragraph. */
export function Skeleton({
    lines = 1,
    lineHeight = 16,
    centred = false,
    style,
    testID = 'skeleton',
    accessibilityLabel = 'Loading',
}: SkeletonProps): React.JSX.Element {
    return (
        <View
            testID={testID}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ busy: true }}
            style={[styles.lines, centred && styles.centred, style]}
        >
            {Array.from({ length: lines }, (_, index) => (
                <SkeletonBlock
                    key={index}
                    height={lineHeight}
                    width={lines > 1 && index === lines - 1 ? '60%' : '100%'}
                />
            ))}
        </View>
    );
}

export interface SkeletonImageProps {
    aspectRatio?: number;
    style?: StyleProp<ViewStyle>;
    testID?: string;
    accessibilityLabel?: string;
}

/** A rounded placeholder standing in for an image that is still downloading. */
export function SkeletonImage({
    aspectRatio = 4 / 3,
    style,
    testID = 'image-skeleton',
    accessibilityLabel = 'Loading image',
}: SkeletonImageProps): React.JSX.Element {
    return (
        <View
            testID={testID}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ busy: true }}
            style={[styles.image, { aspectRatio }, style]}
        >
            <SkeletonBlock height="100%" radius={24} />
        </View>
    );
}

const styles = StyleSheet.create({
    image: {
        width: '100%',
    },
    block: {
        backgroundColor: colours.inputBackground,
    },
    lines: {
        width: '100%',
        gap: 10,
    },
    centred: {
        alignItems: 'center',
    },
});
