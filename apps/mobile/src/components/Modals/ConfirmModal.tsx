import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { BatLoader } from "@components/Display/BatLoader";
import { colours } from "@theme/colours";
import { textStyles } from "@theme/fonts";
import { Button } from "../Common/Button";

export interface ConfirmModalProps {
    visible: boolean;
    title: string;
    message?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
    loading?: boolean;
    onConfirm: () => void;
    onCancel?: () => void;
}

export const ConfirmModal = ({ visible, ...props }: ConfirmModalProps) => (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={props.loading ? props.onCancel ?? (() => { }) : props.onCancel ?? props.onConfirm}>
        <ConfirmDialog {...props} />
    </Modal>
);

export const ConfirmDialog = ({
    title,
    message,
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    destructive = false,
    loading = false,
    onConfirm,
    onCancel,
}: Omit<ConfirmModalProps, "visible">) => (
    // Neither Pressable is accessible: iOS would otherwise merge the dialog into
    // one element, hiding the buttons from VoiceOver (and UI tests).
    <Pressable testID="confirm-modal-backdrop" style={styles.backdrop} onPress={loading ? undefined : onCancel} accessible={false}>
        {/* Swallows taps so they don't reach the backdrop. */}
        <Pressable style={styles.modal} onPress={() => { }} accessible={false}>
            {loading && <BatLoader size={64} style={styles.spinner} />}
            <Text style={[styles.title, loading && styles.centred]}>{title}</Text>
            {message && <Text style={[styles.message, loading && styles.centred]}>{message}</Text>}
            {!loading &&
                <View style={styles.actions}>
                    <Button variant={destructive ? "dark" : "light"} size="medium" label={confirmLabel} onPress={onConfirm} />
                    {onCancel && <Button variant={destructive ? "light" : "dark"} size="medium" label={cancelLabel} onPress={onCancel} />}
                </View>
            }
            {loading && onCancel &&
                <View style={styles.actions}>
                    <Button variant="light" size="medium" label={cancelLabel} onPress={onCancel} />
                </View>
            }
        </Pressable>
    </Pressable>
);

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
    message: {
        ...textStyles.subtitle,
        textAlign: "left",
    },
    actions: {
        marginTop: 16,
        gap: 12,
    },
    spinner: {
        alignSelf: "center",
        marginBottom: 8,
    },
    centred: {
        textAlign: "center",
    },
});
