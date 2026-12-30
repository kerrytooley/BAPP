import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LoadingOverlay } from '@components/Modals/LoadingOverlay';
import { useDelayedVisibility } from '../hooks/useDelayedVisibility';

export interface LoadingOverlayApi {
    /** Requests the full-screen loader with `message`; call the returned function when the work is done. */
    show: (message: string) => () => void;
}

// Outside a provider (e.g. isolated component tests) the loader is simply skipped.
const LoadingOverlayContext = createContext<LoadingOverlayApi>({ show: () => () => undefined });

export const useLoadingOverlay = (): LoadingOverlayApi => useContext(LoadingOverlayContext);

interface Request {
    id: number;
    message: string;
}

/**
 * Hosts the app-wide loader above the navigator, so it stays put while the
 * screen underneath changes (e.g. create survey -> admin code). Requests stack;
 * the newest message wins, and the loader goes once every request has ended.
 */
export function LoadingOverlayProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
    const [requests, setRequests] = useState<Request[]>([]);
    const nextId = useRef(0);
    const lastMessage = useRef('');

    const show = useCallback((message: string) => {
        const id = ++nextId.current;
        setRequests((current) => [...current, { id, message }]);
        return () => setRequests((current) => current.filter((request) => request.id !== id));
    }, []);

    const active = requests.length > 0;
    // Keep the last message while the loader fades out after its request ends.
    if (active) lastMessage.current = requests[requests.length - 1].message;
    const visible = useDelayedVisibility(active);
    const api = useMemo(() => ({ show }), [show]);

    return (
        <LoadingOverlayContext.Provider value={api}>
            <View style={styles.host}>
                {children}
                {visible && <LoadingOverlay message={lastMessage.current} />}
            </View>
        </LoadingOverlayContext.Provider>
    );
}

const styles = StyleSheet.create({
    host: {
        flex: 1,
    },
});
