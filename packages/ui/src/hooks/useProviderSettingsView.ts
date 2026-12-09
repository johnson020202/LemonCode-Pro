import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { IProviderSettingsService, ProviderSettingsView } from "@lcode/services";
import { withDeadline } from "@/lib/asyncDeadline.js";
import { createProviderSettingsLoadTimeoutError } from "@/lib/providerSettingsLoadError.js";
import { logger } from "@/logger.js";
import { getProviderSettingsSnapshot, reloadProviderSettingsSnapshot, subscribeProviderSettingsSnapshot, type ProviderSettingsState } from "@/lib/providerSettingsSnapshot.js";
const LOAD_ATTEMPT_TIMEOUT_MS = 6000;
const LOAD_RETRY_INTERVAL_MS = 5000;
const LOAD_MAX_ATTEMPTS = 12;
interface ProviderSettingsRead { state: ProviderSettingsState; reload(): void; }
interface ProviderSettingsServiceRead extends ProviderSettingsRead { commit(view: ProviderSettingsView): void; }
export function useProviderSettingsView(): ProviderSettingsRead {
    const state = useSyncExternalStore(subscribeProviderSettingsSnapshot, getProviderSettingsSnapshot, getProviderSettingsSnapshot);
    return {
        state,
        reload: useCallback(() => {
            void reloadProviderSettingsSnapshot().catch((error) => {
                logger.warn("[ProviderSettings] \u91CD\u8BD5\u52A0\u8F7D\u6839 Environment \u5931\u8D25", { error });
            });
        }, []),
    };
}
interface OwnedProviderSettingsState { service: IProviderSettingsService; state: ProviderSettingsState; }
export function useProviderSettingsServiceView(service: IProviderSettingsService): ProviderSettingsServiceRead {
    const [reloadVersion, reload] = useReducer((value: number) => value + 1, 0);
    const [owned, setOwned] = useState<OwnedProviderSettingsState>({ service, state: { status: "loading" }, });
    const ownedRef = useRef(owned);
    ownedRef.current = owned;
    const serviceRef = useRef(service);
    serviceRef.current = service;
    const generationRef = useRef(0);
    const latestRevisionRef = useRef(-1);
    const visibleState = owned.service === service ? owned.state : ({ status: "loading" } as const);
    const commitView = useCallback((view: ProviderSettingsView): boolean => {
        if (serviceRef.current !== service || ownedRef.current.service !== service) {
            return false;
        }
        const current = ownedRef.current.state;
        const currentRevision = current.status === "ready" ? current.view.revision : -1;
        const latestRevision = Math.max(currentRevision, latestRevisionRef.current);
        if (view.revision < latestRevision) {
            return false;
        }
        if (view.revision === latestRevision && current.status === "ready") {
            return false;
        }
        latestRevisionRef.current = view.revision;
        setOwned({ service, state: { status: "ready", view } });
        return true;
    }, [service]);
    useEffect(() => {
        generationRef.current += 1;
        const generation = generationRef.current;
        const previous = ownedRef.current;
        const retainedReady = previous.service === service && previous.state.status === "ready" ? previous.state : null;
        setOwned({ service, state: retainedReady ?? { status: "loading" } });
        latestRevisionRef.current = retainedReady?.view.revision ?? -1;
        let hasReadyView = retainedReady !== null;
        const commit = (view: ProviderSettingsView): void => {
            if (generation !== generationRef.current)
                return;
            if (commitView(view)) {
                hasReadyView = true;
            }
        };
        const subscription = service.onDidChange(commit);
        let retryTimer: ReturnType<typeof setTimeout> | null = null;
        let attempts = 0;
        const load = async (): Promise<void> => {
            attempts += 1;
            try {
                const view = await withDeadline(service.getView(), LOAD_ATTEMPT_TIMEOUT_MS, () => createProviderSettingsLoadTimeoutError(LOAD_ATTEMPT_TIMEOUT_MS));
                if (generation !== generationRef.current)
                    return;
                hasReadyView = true;
                commit(view);
            }
            catch (cause) {
                if (generation !== generationRef.current)
                    return;
                const error = cause instanceof Error ? cause : new Error(String(cause));
                logger.warn("[ProviderSettings] \u52A0\u8F7D\u76EE\u6807 Environment \u5931\u8D25", { error });
                if (!hasReadyView)
                    setOwned({ service, state: { status: "error", error } });
                if (attempts < LOAD_MAX_ATTEMPTS) {
                    retryTimer = setTimeout(() => {
                        retryTimer = null;
                        void load();
                    }, LOAD_RETRY_INTERVAL_MS);
                }
            }
        };
        void load();
        return () => {
            generationRef.current += 1;
            subscription.dispose();
            if (retryTimer)
                clearTimeout(retryTimer);
        };
    }, [commitView, reloadVersion, service]);
    return {
        state: visibleState,
        reload: useCallback(() => reload(), []),
        commit: useCallback((view: ProviderSettingsView) => {
            commitView(view);
        }, [commitView]),
    };
}
