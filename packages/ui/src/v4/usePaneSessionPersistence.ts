import { useEffect, useRef } from "react";
import { isRendererReloadNavigation } from "@/lib/rendererNavigation.js";
const STORAGE_PREFIX = "lcode-v4-last-session:v1:";
function storageKey(workspaceKey: string): string {
    return `${STORAGE_PREFIX}${workspaceKey}`;
}
function readPersistedPaneSession(workspaceKey: string): string | null {
    try {
        return localStorage.getItem(storageKey(workspaceKey));
    }
    catch {
        return null;
    }
}
function persistPaneSession(workspaceKey: string, sessionId: string | null): void {
    try {
        if (sessionId) {
            localStorage.setItem(storageKey(workspaceKey), sessionId);
        }
        else {
            localStorage.removeItem(storageKey(workspaceKey));
        }
    }
    catch {
    }
}
interface UsePaneSessionPersistenceParams {
    workspaceKey: string;
    activeSessionId: string | null;
    draftFocusVersion: number;
    enabled?: boolean;
    selectSession: (sessionId: string) => void;
}
function shouldRestorePersistedPaneSession(params: { activeSessionId: string | null; draftFocusVersion: number; enabled: boolean; rendererReload: boolean; }): boolean {
    return (params.enabled &&
        params.rendererReload &&
        params.activeSessionId === null &&
        params.draftFocusVersion === 0);
}
export function usePaneSessionPersistence({ workspaceKey, activeSessionId, draftFocusVersion, enabled = true, selectSession, }: UsePaneSessionPersistenceParams): void {
    const restoredKeysRef = useRef<Set<string>>(new Set());
    const rendererReloadRestoreAvailableRef = useRef(isRendererReloadNavigation());
    const pendingRestoreRef = useRef<{ workspaceKey: string; sessionId: string; } | null>(null);
    const selectSessionRef = useRef(selectSession);
    selectSessionRef.current = selectSession;
    useEffect(() => {
        if (!enabled)
            return;
        if (restoredKeysRef.current.has(workspaceKey))
            return;
        restoredKeysRef.current.add(workspaceKey);
        const rendererReload = rendererReloadRestoreAvailableRef.current;
        rendererReloadRestoreAvailableRef.current = false;
        if (!shouldRestorePersistedPaneSession({ activeSessionId, draftFocusVersion, enabled, rendererReload, })) {
            if (activeSessionId === null) {
                persistPaneSession(workspaceKey, null);
            }
            return;
        }
        const stored = readPersistedPaneSession(workspaceKey);
        if (stored) {
            pendingRestoreRef.current = { workspaceKey, sessionId: stored };
            selectSessionRef.current(stored);
        }
    }, [enabled, workspaceKey]);
    useEffect(() => {
        if (!enabled)
            return;
        if (!restoredKeysRef.current.has(workspaceKey))
            return;
        const pendingRestore = pendingRestoreRef.current;
        if (pendingRestore?.workspaceKey === workspaceKey) {
            if (activeSessionId === null) {
                return;
            }
            pendingRestoreRef.current = null;
        }
        persistPaneSession(workspaceKey, activeSessionId);
    }, [activeSessionId, enabled, workspaceKey]);
}
