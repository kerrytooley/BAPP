import { Platform, StyleProp, StyleSheet, ViewStyle, View, Text, TouchableOpacity } from "react-native";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { Edit as EditIcon } from "@components/Common/Icons";
import { fonts, textStyles } from "@theme/fonts";
import { colours } from "@theme/colours";
import { formatTime } from "@utils/dateTimeUtils";

export interface TimePickerInputProps {
    fieldLabel: string;
    /** Small text beside the label, e.g. "15 minutes before sunset". */
    info?: string | null;
    value?: Date;
    onChange?: (time: Date) => void;
    onOpen?: () => void;
    style?: StyleProp<ViewStyle>;
    error?: string | null;
    testID?: string;
}

export const TimePickerInput = ({
    fieldLabel,
    info,
    value,
    onChange,
    onOpen,
    style,
    error,
    testID,
}: TimePickerInputProps) => {
    const [show, setShow] = useState(false);

    const toggleShow = () => {
        const next = !show;
        setShow(next);
        if (next) {
            onOpen?.();
            if (!value) onChange?.(new Date());
        }
    };

    const handleChange = (event: DateTimePickerEvent, selected?: Date) => {
        // Android shows a one-shot dialog that re-opens on every render while mounted.
        if (event.type === 'dismissed' || Platform.OS === 'android') setShow(false);
        if (event.type === 'dismissed') return;
        if (selected) onChange?.(selected);
    };

    const displayValue = value
        ? formatTime(value)
        : 'HH:MM';

    return (
        <View style={[styles.field, style]}>
            <View style={styles.inputTitle}>
                <Text style={styles.inputTitleText}>{fieldLabel}</Text>
                {!!info && <Text style={styles.info}>{info}</Text>}
            </View>
            <TouchableOpacity testID={testID} style={[styles.inputBox, !!error && styles.inputBoxError]} onPress={toggleShow} activeOpacity={0.7} accessibilityLabel={displayValue} accessibilityHint={error ?? undefined}>
                <Text style={[styles.inputText, !value && styles.placeholder]}>
                    {displayValue}
                </Text>
                <EditIcon />
            </TouchableOpacity>
            {!!error && <Text style={styles.errorText}>{error}</Text>}
            {show && (
                <DateTimePicker
                    value={value ?? new Date()}
                    mode="time"
                    is24Hour={true}
                    display="spinner"
                    onChange={handleChange}
                    themeVariant="dark"
                    style={styles.picker}
                />
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    // The iOS spinner has a fixed intrinsic width, so centre it on wide screens (iPad).
    picker: {
        alignSelf: "center",
    },
    field: {
        width: '100%',
        alignItems: 'center',
    },
    inputTitle: {
        paddingVertical: 8,
        flexDirection: 'row',
        flexWrap: 'wrap',
        columnGap: 8,
        alignSelf: 'flex-start',
        alignItems: 'baseline',
    },
    inputTitleText: {
        ...textStyles.inputTitleText,
        textTransform: 'uppercase',
        color: colours.inputTitle,
        textAlign: 'left',
    },
    info: {
        ...textStyles.inputText,
        fontSize: fonts.size.sm,
        color: colours.inputTitle,
    },
    inputBox: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 20,
        alignSelf: 'stretch',
        borderRadius: 16,
        backgroundColor: colours.inputBackground,
        borderStyle: 'solid',
        borderColor: colours.inputBorder,
        borderWidth: 1,
        paddingHorizontal: 16,
        paddingVertical: 15,
    },
    inputText: {
        ...textStyles.dateTimeInputText,
        color: colours.light,
    },
    placeholder: {
        color: colours.placeholderText,
    },
    inputBoxError: {
        borderColor: colours.red,
    },
    errorText: {
        ...textStyles.inputText,
        fontSize: fonts.size.sm,
        color: colours.red,
        paddingTop: 6,
        alignSelf: 'flex-start',
    },
});
