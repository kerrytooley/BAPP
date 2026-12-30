import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { SurveyContext } from "@bapp/domain";
import { useSurveyService } from "@services/surveyServiceContext";
import { ConfirmModal } from "@components/Modals/ConfirmModal";
import { exportSurveyContext } from "@services/export/exportSurvey";
import { forgetRecentSurvey } from "@services/recentSurveys";
import { reportError } from "@services/crashReporting";

interface ActiveSurvey {
    context: SurveyContext | null;
}

const ActiveSurveyContext = createContext<ActiveSurvey | null>(null);

const LOST_MESSAGE = "This survey was deleted or this device's access to it was removed, so it will be removed from this device.";

export function ActiveSurveyProvider({
    surveyId,
    children,
    onLeave,
}: {
    surveyId: string | undefined;
    children: ReactNode;
    /** Called once a lost survey has been removed from this device. */
    onLeave?: () => void;
}): React.JSX.Element {
    const service = useSurveyService();
    const [context, setContext] = useState<SurveyContext | null>(null);
    // The survey this device lost, and the last copy of it, for the export.
    const [lostId, setLostId] = useState<string | null>(null);
    const lastContext = useRef<SurveyContext | null>(null);
    const [exporting, setExporting] = useState(false);
    const [exportFailed, setExportFailed] = useState(false);

    useEffect(() => {
        if (surveyId === undefined) {
            setContext(null);
            return;
        }
        return service.subscribeSurveyContext(
            surveyId,
            (ctx) => {
                lastContext.current = ctx;
                setContext(ctx);
                service.prefetchMedia(ctx);
            },
            () => setLostId(surveyId),
        );
    }, [service, surveyId]);

    const lost = lostId !== null ? lastContext.current : null;
    const canExport = !!lost && lost.survey.id === lostId && service.isAdmin(lost.survey);

    const removeLost = async () => {
        const id = lostId;
        if (!id) return;
        await Promise.all([
            forgetRecentSurvey(id, "admin"),
            forgetRecentSurvey(id, "surveyor"),
            service.forgetSurvey(id),
        ]).catch((e) => reportError(e, "Error removing a lost survey"));
        setLostId(null);
        setExportFailed(false);
        onLeave?.();
    };

    const exportLost = async () => {
        if (!lost) return;
        setExporting(true);
        setExportFailed(false);
        try {
            await exportSurveyContext(service, lost);
        } catch (e) {
            reportError(e, "Error exporting a lost survey");
            setExportFailed(true);
        } finally {
            setExporting(false);
        }
    };

    // While switching surveys the previous survey's context is still held until the
    // new subscription emits; never expose it, so screens see "loading" (null) instead.
    const active = context !== null && context.survey.id === surveyId ? context : null;

    return (
        <ActiveSurveyContext.Provider value={{ context: active }}>
            {children}
            <ConfirmModal
                visible={lostId !== null}
                title="Survey no longer available"
                message={exportFailed
                    ? `${LOST_MESSAGE}\n\nCouldn't export a copy. Please try again.`
                    : canExport ? `${LOST_MESSAGE} Export a copy first if you need one.` : LOST_MESSAGE}
                confirmLabel="Remove from this device"
                cancelLabel="Export a copy"
                loading={exporting}
                onConfirm={() => void removeLost()}
                onCancel={canExport && !exporting ? () => void exportLost() : undefined}
            />
        </ActiveSurveyContext.Provider>
    );
}

export function useActiveSurvey(): ActiveSurvey {
    const value = useContext(ActiveSurveyContext);
    if (value === null) {
        throw new Error("useActiveSurvey must be used within an ActiveSurveyProvider");
    }
    return value;
}
