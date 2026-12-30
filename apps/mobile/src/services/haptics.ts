import * as Haptics from 'expo-haptics';

/**
 * Fire-and-forget haptic cues. Haptics are a nicety, so failures (no motor,
 * simulator, older binary without the native module) are ignored.
 */
function safely(fn: () => Promise<void>): void {
    try {
        void fn().catch(() => undefined);
    } catch {
        // Missing native module: carry on without haptics.
    }
}

export const haptics = {
    /** A light tap confirming a press has been registered. */
    tap: () => safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
    success: () => safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
    error: () => safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
