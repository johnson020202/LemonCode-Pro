import { useCallback, useEffect, useMemo, useState } from "react";
import { isLCodeAgentProvider, LCODE_AGENT_PROVIDER, type LCodeProvider } from "@lcode/shared";
import type { IModelSelectionService, ModelSelectionView } from "@lcode/services";
import { buildModelConfigMissingUiError, type ModelConfigMissingUiError } from "@/lib/chatPrepareError.js";
import { logger } from "@/logger.js";
type DraftModelReadinessStatus = "checking" | "ready" | "missing" | "check-failed";
interface DraftModelReadinessState { gateKey: string; status: DraftModelReadinessStatus; dismissed: boolean; }
interface DraftModelReadinessGate {
    agentStartupAllowed: boolean;
    error: ModelConfigMissingUiError | null;
    dismissError(): void;
    ensureReadyForSend(): Promise<boolean>;
    markProviderNotReady(): void;
}
function resolveModelSelectionReadinessStatus(view: ModelSelectionView): Extract<DraftModelReadinessStatus, "ready" | "missing"> {
    return view.providers.some((provider) => provider.models.length > 0) ? "ready" : "missing";
}
export function useDraftModelReadinessGate(params: {
    workspacePath: string;
    workspaceIdentity?: string;
    provider?: LCodeProvider;
    sessionId: string | null;
    modelSelectionService: Pick<IModelSelectionService, "getView" | "onDidChange">;
}): DraftModelReadinessGate {
    const { workspacePath, workspaceIdentity, provider, sessionId, modelSelectionService } = params;
    const workspaceKey = workspaceIdentity?.trim() || workspacePath;
    const displayProvider = provider ?? LCODE_AGENT_PROVIDER;
    const enabled = sessionId === null && isLCodeAgentProvider(displayProvider);
    const gateKey = `${workspaceKey}\u0000${displayProvider}`;
    const [state, setState] = useState<DraftModelReadinessState>(() => ({ gateKey, status: enabled ? "checking" : "ready", dismissed: false, }));
    const commitStatus = useCallback((status: DraftModelReadinessStatus, options: { revealMissing?: boolean; } = {}) => {
        setState((current) => ({
            gateKey,
            status,
            dismissed: status === "missing"
                ? options.revealMissing
                    ? false
                    : current.gateKey === gateKey && current.status === "missing"
                        ? current.dismissed
                        : false
                : false,
        }));
    }, [gateKey]);
    useEffect(() => {
        if (!enabled) {
            commitStatus("ready");
            return;
        }
        commitStatus("checking");
        let disposed = false;
        let registryEventVersion = 0;
        const applyStatus = (status: DraftModelReadinessStatus) => {
            if (disposed)
                return;
            commitStatus(status);
        };
        const subscription = modelSelectionService.onDidChange((view) => {
            registryEventVersion += 1;
            applyStatus(resolveModelSelectionReadinessStatus(view));
        });
        const initialReadVersion = registryEventVersion;
        void modelSelectionService
            .getView()
            .then((view) => {
            if (registryEventVersion !== initialReadVersion)
                return;
            applyStatus(resolveModelSelectionReadinessStatus(view));
        })
            .catch((error) => {
            handleReadinessFailure(error);
        });
        function handleReadinessFailure(error: unknown) {
            if (disposed)
                return;
            commitStatus("check-failed");
            logger.warn("[v4-draft-readiness] provider registry \u68C0\u67E5\u5931\u8D25\uFF0C\u56DE\u843D Host \u95E8\u7981", { error: error instanceof Error ? error.message : String(error), workspaceKey, });
        }
        return () => {
            disposed = true;
            subscription?.dispose();
        };
    }, [commitStatus, enabled, modelSelectionService, workspaceKey]);
    const effectiveState: DraftModelReadinessState = state.gateKey === gateKey
        ? state
        : { gateKey, status: enabled ? "checking" : "ready", dismissed: false };
    const markProviderNotReady = useCallback(() => {
        commitStatus("missing", { revealMissing: true });
    }, [commitStatus]);
    const ensureReadyForSend = useCallback(async (): Promise<boolean> => {
        if (!enabled)
            return true;
        try {
            const view = await modelSelectionService.getView();
            const status = resolveModelSelectionReadinessStatus(view);
            commitStatus(status, { revealMissing: status === "missing" });
            if (status === "missing") {
                logger.info("[v4-draft-readiness] \u65E0\u53EF\u7528 provider/model\uFF0C\u8349\u7A3F\u9996\u53D1\u5728 UI admission \u62D2\u7EDD", { providerCount: view.providers.length, revision: view.revision, workspaceKey, });
                return false;
            }
            return true;
        }
        catch (error) {
            commitStatus("check-failed");
            logger.warn("[v4-draft-readiness] \u9996\u53D1\u590D\u67E5 provider registry \u5931\u8D25\uFF0C\u56DE\u843D Host \u95E8\u7981", { error: error instanceof Error ? error.message : String(error), workspaceKey, });
            return true;
        }
    }, [commitStatus, enabled, modelSelectionService, workspaceKey]);
    const error = useMemo(() => enabled && effectiveState.status === "missing" && !effectiveState.dismissed
        ? buildModelConfigMissingUiError()
        : null, [effectiveState.dismissed, effectiveState.status, enabled]);
    const dismissError = useCallback(() => {
        setState((current) => current.gateKey === gateKey && current.status === "missing"
            ? { ...current, dismissed: true }
            : current);
    }, [gateKey]);
    return {
        agentStartupAllowed: !enabled || effectiveState.status === "ready" || effectiveState.status === "check-failed",
        error,
        dismissError,
        ensureReadyForSend,
        markProviderNotReady,
    };
}
