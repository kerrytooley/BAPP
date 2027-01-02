import { Modal, Pressable, StyleSheet, Text, TouchableOpacity } from "react-native";
import { useState } from "react";
import { Info } from "@components/Common/Icons";
import { colours } from "@theme/colours";
import { textStyles } from "@theme/fonts";

export interface InfoTooltipProps {
    title: string;
    /** One entry per paragraph. */
    paragraphs: string[];
}

/** An info icon that opens the longer explanation, in the style of the species cards. */
export const InfoTooltip = ({ title, paragraphs }: InfoTooltipProps) => {
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);

    return (
        <>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={title} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} onPress={() => setOpen(true)}>
                <Info width={20} />
            </TouchableOpacity>
            <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
                {/* Neither Pressable is accessible, or iOS merges the card into one element. */}
                <Pressable testID="info-tooltip-backdrop" style={styles.backdrop} onPress={close} accessible={false}>
                    <Pressable style={styles.modal} onPress={() => { }} accessible={false}>
                        <Text style={styles.title}>{title}</Text>
                        {paragraphs.map((paragraph) => <Text key={paragraph} style={styles.text}>{paragraph}</Text>)}
                    </Pressable>
                </Pressable>
            </Modal>
        </>
    );
};

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: "rgba(0, 0, 0, 0.7)",
        justifyContent: "center",
        alignItems: "center",
        padding: 24,
    },
    modal: {
        width: "100%",
        backgroundColor: colours.cardbackground,
        borderRadius: 16,
        padding: 24,
        gap: 8,
    },
    title: {
        ...textStyles.title,
        textAlign: "left",
    },
    text: {
        ...textStyles.subtitle,
        textAlign: "left",
    },
});
