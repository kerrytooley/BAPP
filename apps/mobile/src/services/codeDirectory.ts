import * as SecureStore from "expo-secure-store";
import type { CodeDirectory, CodeTarget } from "@bapp/domain";

export const CODE_DIRECTORY_KEY = "bapp.codes.v1";
/** Enough for every survey a device realistically uses within the retention period. */
export const MAX_REMEMBERED_CODES = 40;

type Entry = CodeTarget & { code: string };

const isEntry = (v: unknown): v is Entry => {
    const e = v as Entry;
    return !!e && typeof e.code === "string" && typeof e.surveyId === "string"
        && (e.role === "admin" || e.role === "surveyor");
};

/**
 * The codes this device has used, in the platform's secure storage (Keychain /
 * Keystore): codes are credentials, so not AsyncStorage. Lets a code be
 * re-entered offline once it has been used once. Newest first.
 */
export class SecureCodeDirectory implements CodeDirectory {
    async get(code: string): Promise<CodeTarget | null> {
        const entry = (await this.read()).find((e) => e.code === code);
        return entry ? { surveyId: entry.surveyId, role: entry.role } : null;
    }

    async put(code: string, target: CodeTarget): Promise<void> {
        const rest = (await this.read()).filter((e) => e.code !== code);
        await this.write([{ code, surveyId: target.surveyId, role: target.role }, ...rest].slice(0, MAX_REMEMBERED_CODES));
    }

    async forgetSurvey(surveyId: string): Promise<void> {
        await this.write((await this.read()).filter((e) => e.surveyId !== surveyId));
    }

    private async read(): Promise<Entry[]> {
        try {
            const raw = await SecureStore.getItemAsync(CODE_DIRECTORY_KEY);
            const parsed: unknown = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
        } catch {
            return [];
        }
    }

    private async write(entries: Entry[]): Promise<void> {
        try {
            await SecureStore.setItemAsync(CODE_DIRECTORY_KEY, JSON.stringify(entries), {
                keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
            });
        } catch (e) {
            console.error("Failed to save codes", e);
        }
    }
}
