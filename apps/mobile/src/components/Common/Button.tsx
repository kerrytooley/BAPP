import type { StyleProp, ViewStyle } from 'react-native';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { textStyles } from '@theme/fonts';
import { colours } from '@theme/colours';
import { MapPin, Plus, RightArrow, ChevronLeft } from '@components/Common/Icons';

export interface ButtonProps {
  variant?: 'dark' | 'light';
  size?: 'medium' | 'large';
  action?: 'add' | 'right arrow' | 'location'
  label: string;
  disabled?: boolean;
  /** Shows a spinner and ignores taps while the press's work is in progress. */
  loading?: boolean;
  onPress?: () => void;
  /** Called when tapped while disabled, e.g. to explain why it's unavailable. */
  onDisabledPress?: () => void;
  style?: StyleProp<ViewStyle>;
  /** Defaults to the label; set it when the same label appears more than once on a screen. */
  testID?: string;
}

export interface ButtonGroupProps {
  variant?: 'mixed' | 'dark' | 'light';
  labels: Array<string>;
  actions?: Array<"add" | "location" | "right arrow"> | "add" | "location" | "right arrow";
  disabled?: Array<boolean>;
  loading?: Array<boolean>;
  onPress: Array<() => void>
}

export const Button = ({
  variant = 'dark',
  size = 'large',
  action,
  label,
  style,
  disabled,
  loading = false,
  onPress,
  onDisabledPress,
  testID = label,
}: ButtonProps) => {
  // While loading, keep the button's normal look (not greyed out) so it reads as "working", not "unavailable".
  const greyedOut = disabled && !loading;
  const modeStyle = greyedOut ? styles.disabled : styles[variant];
  const textModeStyle = greyedOut ? styles.disabledText : styles[`${variant}Text` as keyof typeof styles];
  const sizeStyle = styles[size];
  const textSizeStyle = textSizeStyles[size];
  const appearance = loading ? "loading" : disabled ? "disabled" : "enabled";

  return (
    <TouchableOpacity testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || loading, busy: loading }} disabled={loading || (disabled && !onDisabledPress)} activeOpacity={disabled || loading ? 1 : 0.6} onPress={loading ? undefined : disabled ? onDisabledPress : onPress}>
      {/* Keyed remount: Android doesn't always repaint style changes inside TouchableOpacity. */}
      <View key={appearance} style={[styles.button, modeStyle, sizeStyle, style]} >
        <Text style={[textStyles.buttonLabel, textModeStyle, textSizeStyle]}>{label}</Text>
        {loading
          ? <ActivityIndicator testID="button-spinner" size="small" color={variant === "light" ? colours.dark : colours.light} style={styles.actionItem} />
          : <>
            {action === "add" && <Plus style={styles.actionItem} />}
            {action === "right arrow" && <RightArrow style={styles.actionItem} />}
            {action === "location" && <MapPin style={styles.actionItem} stroke={colours.light} strokeWidth={2} />}
          </>}
      </View>
    </TouchableOpacity>
  );
};

export const ButtonGroup = ({
  variant = 'dark',
  labels,
  actions,
  disabled,
  loading,
  onPress
}: ButtonGroupProps) => {

  const buttonVariant = (index: number): ButtonProps['variant'] => {
    if (variant === 'mixed') return index === 0 ? 'light' : 'dark';
    if (variant === 'light') return 'light';
    return 'dark';
  };

  return (
    <View style={styles.buttonGroup}>
      {labels.map((label, index) => (
        <Button
          key={`${label}-${index}`}
          label={label}
          action={typeof actions === "string" ? actions : actions?.[index]}
          variant={buttonVariant(index)}
          disabled={disabled?.[index]}
          loading={loading?.[index]}
          onPress={onPress[index]}
        />
      ))}
    </View>
  )
}

export interface BackButtonProps {
  navigation: { goBack: () => void };
}

export const BackButton = ({
  navigation
}: BackButtonProps) => {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} style={styles.backButton}
      onPress={() => {
        navigation.goBack();
      }}
    >
      <ChevronLeft width={28} />
    </TouchableOpacity>
  );
}

export const InlineButton = ({
  label,
  onPress,
  loading = false,
}: ButtonProps) => {
  return (
    <TouchableOpacity
      testID={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: loading, busy: loading }}
      disabled={loading}
      onPress={onPress}
      style={styles.inlineButton}
    >
      <Text style={styles.inlineButtonText}>{label}</Text>
      {loading && <ActivityIndicator testID="button-spinner" size="small" color={colours.light} />}
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  inlineButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  button: {
    borderRadius: 48,
    width: "100%",
    minWidth: '100%',
    borderStyle: "solid",
    borderWidth: 1,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  dark: {
    backgroundColor: colours.dark,
    borderColor: colours.light,
  },
  darkText: {
    color: colours.light,
  },
  light: {
    backgroundColor: colours.light,
    borderColor: colours.light,
  },
  lightText: {
    color: colours.dark,
  },
  disabled: {
    backgroundColor: colours.inputBackground,
    borderColor: colours.buttonBorder,
  },
  disabledText: {
    color: colours.placeholderText,
  },
  medium: {
    paddingVertical: 11,
    paddingHorizontal: 20,
  },
  mediumText: {
    fontSize: 14,
  },
  large: {
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  largeText: {
    fontSize: 16,
  },
  actionItem: {
    position: 'absolute',
    right: 16
  },
  buttonGroup: {
    width: '100%',
    gap: 16
  },
  backButton: {
    alignSelf: "flex-start",
  },
  inlineButtonText: {
    ...textStyles.subtitle,
    color: colours.light,
  }
});

const textSizeStyles = {
  medium: styles.mediumText,
  large: styles.largeText,
};
