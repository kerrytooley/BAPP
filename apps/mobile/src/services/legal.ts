import AsyncStorage from "@react-native-async-storage/async-storage";
import { CURRENT_TERMS_VERSION } from "@bapp/domain";

/** Published from kerrytooley/BAPP-Privacy-Policy (the authoritative copy). */
export const PRIVACY_URL = "https://kerrytooley.github.io/BAPP-Privacy-Policy/";
export const TERMS_URL = "https://kerrytooley.github.io/BAPP-Privacy-Policy/terms.html";
/** Not agreed yet (Kerry to-do); the Support link is hidden until it is set. */
export const SUPPORT_EMAIL: string | null = null;

const termsKey = (version: string) => `bapp.termsAccepted.${version}`;

/** Whether this device has accepted these terms (asked once per version). */
export async function hasAcceptedTerms(version: string = CURRENT_TERMS_VERSION): Promise<boolean> {
    try {
        return (await AsyncStorage.getItem(termsKey(version))) !== null;
    } catch {
        return false;
    }
}

export async function recordTermsAccepted(version: string = CURRENT_TERMS_VERSION, now: Date = new Date()): Promise<void> {
    try {
        await AsyncStorage.setItem(termsKey(version), now.toISOString());
    } catch (e) {
        console.error("Failed to record terms acceptance", e);
    }
}

/** "14 Feb 2027": when a survey is deleted automatically. */
export function formatDeletionDate(date: Date): string {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
