import { useCallback, useEffect, useRef, useState } from "react";
import type { UserInfo } from "@lcode/shared";
import type { ModelSelectionView } from "@lcode/services";
import { resolveProviderAvailabilityState } from "@/lib/modelProviderAvailability.js";
import { logger } from "@/logger.js";
interface ProviderAvailabilityLoginEntryGuardResult { hasUsableProvider: boolean; providerCount: number; shouldOpenLoginEntry: boolean; }
export function useProviderAvailabilityLoginEntryGuard({ enabled = true, user, isRestoringOAuthSession, providerFamilyDomain, modelSelectionView, modelSelectionError, refreshProviderState, readModelSelectionView, setLoginEntryOpen, }: {
    enabled?: boolean;
    user: UserInfo | null;
    isRestoringOAuthSession: boolean;
    providerFamilyDomain: string | null | undefined;
    modelSelectionView: ModelSelectionView | null;
    modelSelectionError?: Error;
    refreshProviderState: () => Promise<void>;
    readModelSelectionView: () => Promise<ModelSelectionView>;
    setLoginEntryOpen: (open: boolean) => void;
}) {
    const [startupCheckCompleted, setStartupCheckCompleted] = useState(!enabled);
    const startupCheckCompletedRef = useRef(false);
    const providerAvailabilityHydrated = modelSelectionView !== null;
    const syncLoginEntryWithProviderAvailability = useCallback(async (options: { forceRefresh?: boolean; reason: string; }) => {
        if (!enabled) {
            return {
                hasUsableProvider: true,
                providerCount: modelSelectionView?.providers.length ?? 0,
                shouldOpenLoginEntry: false,
            } satisfies ProviderAvailabilityLoginEntryGuardResult;
        }
        if (options.forceRefresh) {
            await refreshProviderState();
        }
        const refreshedView = options.forceRefresh
            ? await readModelSelectionView()
            : modelSelectionView;
        const availability = resolveProviderAvailabilityState({ modelSelectionView: refreshedView });
        const { hasUsableProvider, providerCount } = availability;
        const shouldOpenLoginEntry = !providerFamilyDomain || (!user && !hasUsableProvider);
        logger.info("[Root] provider \u53EF\u7528\u6027\u767B\u5F55\u5165\u53E3\u5B88\u536B\u5B8C\u6210\u68C0\u67E5", {
            reason: options.reason,
            source: availability.source,
            providerCount,
            hasUsableProvider,
            hasUser: Boolean(user),
            hasProviderFamilyDomain: Boolean(providerFamilyDomain),
            shouldOpenLoginEntry,
        });
        setLoginEntryOpen(shouldOpenLoginEntry);
        return { hasUsableProvider, providerCount, shouldOpenLoginEntry, } satisfies ProviderAvailabilityLoginEntryGuardResult;
    }, [
        enabled,
        modelSelectionView,
        providerFamilyDomain,
        refreshProviderState,
        readModelSelectionView,
        setLoginEntryOpen,
        user,
    ]);
    useEffect(() => {
        if (!enabled) {
            startupCheckCompletedRef.current = true;
            setStartupCheckCompleted(true);
            return;
        }
        if (modelSelectionError) {
            logger.error("[Root] provider \u53EF\u7528\u6027\u8BFB\u53D6\u5931\u8D25\uFF0C\u7ED3\u675F\u542F\u52A8\u95E8\u7981\u7B49\u5F85", modelSelectionError);
            startupCheckCompletedRef.current = true;
            setStartupCheckCompleted(true);
            return;
        }
        if (startupCheckCompletedRef.current ||
            isRestoringOAuthSession ||
            !providerAvailabilityHydrated) {
            return;
        }
        startupCheckCompletedRef.current = true;
        void syncLoginEntryWithProviderAvailability({ reason: "startup", }).finally(() => {
            setStartupCheckCompleted(true);
        });
    }, [
        enabled,
        isRestoringOAuthSession,
        modelSelectionError,
        providerAvailabilityHydrated,
        syncLoginEntryWithProviderAvailability,
    ]);
    return { startupCheckCompleted, syncLoginEntryWithProviderAvailability, };
}
