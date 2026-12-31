import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { colours } from "@theme/colours";
import { fonts, textStyles } from "@theme/fonts";
import type { SurveyType } from "@utils/surveyTimes";

const OPTIONS: Array<{ value: SurveyType; label: string }> = [
    { value: "dusk", label: "Dusk" },
    { value: "dawn", label: "Dawn" },
];

export interface SurveyTypePickerProps {
    value?: SurveyType;
    onChange: (type: SurveyType) => void;
    hint?: string | null;
}

export const SurveyTypePicker = ({ value, onChange, hint }: SurveyTypePickerProps) => (
    <View style={styles.field}>
        <Text style={styles.title}>Survey Type</Text>
        <View style={styles.options} accessibilityRole="radiogroup">
            {OPTIONS.map((option) => {
                const selected = value === option.value;
                return (
                    <TouchableOpacity
                        key={option.value}
                        testID={`survey-type-${option.value}`}
                        style={[styles.option, selected && styles.optionSelected]}
                        onPress={() => onChange(option.value)}
                        accessibilityLabel={option.label}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                    >
                        <Text style={textStyles.subtitle}>{option.label}</Text>
                        <View style={styles.radioOuter}>
                            {selected && <View style={styles.radioInner} />}
                        </View>
                    </TouchableOpacity>
                );
            })}
        </View>
        {!!hint && <Text style={styles.hint}>{hint}</Text>}
    </View>
);

const styles = StyleSheet.create({
    field: {
        width: "100%",
    },
    title: {
        ...textStyles.inputTitleText,
        paddingVertical: 8,
    },
    options: {
        flexDirection: "row",
        gap: 12,
    },
    option: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colours.inputBorder,
        backgroundColor: colours.inputBackground,
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    optionSelected: {
        borderColor: colours.light,
    },
    radioOuter: {
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 2,
        borderColor: colours.inputBorder,
        alignItems: "center",
        justifyContent: "center",
    },
    radioInner: {
        width: 12,
        height: 12,
        borderRadius: 6,
        backgroundColor: colours.light,
    },
    hint: {
        ...textStyles.inputText,
        fontSize: fonts.size.sm,
        color: colours.inputTitle,
        paddingTop: 6,
    },
});
