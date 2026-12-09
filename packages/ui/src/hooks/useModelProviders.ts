import { useState, useCallback, useMemo, useRef } from "react";
import { withDeadline } from "@/lib/asyncDeadline.js";
import type { ProviderSettingsFormProvider } from "@/lib/providerSettingsFormTypes.js";
import type { ModelConnectivityResult } from "@lcode/shared";
import type { IProviderSettingsService, ProviderSettingsView } from "@lcode/services";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";
import { useProviderSettingsServiceView } from "@/hooks/useProviderSettingsView.js";
import { projectProviderSettingsViewToFormProviders, resolveProviderSettingsFormProviders, resolveProviderOrdering } from "@/lib/providerSettingsFormProjection.js";
import { persistProviderDisplayOrder } from "@/lib/providerDisplayOrderPersistence.js";
import { persistPersonalProviderDeletion } from "@/lib/providerPersonalPersistence.js";
import { persistPersonalProvider } from "@/lib/providerPersonalSave.js";
import type { ProviderOrderView } from "@/lib/modelProviderOrdering.js";
import { probeProviderApiKeys, type ProviderApiKeyProbeRunOptions } from "./providerApiKeyProbe.js";
export type ModelConnectivityOptions = Pick<Parameters<IProviderSettingsService["testModelConnectivity"]>[0], "mode">;
export type TestProviderModelConnectivity = (providerId: string, modelId: string, options?: ModelConnectivityOptions) => Promise<ModelConnectivityResult>;
const REFRESH_TIMEOUT_MS = 30000;
export function useModelProviders(target: {
    workspacePath: string;
    workspaceIdentity?: string;
    connectivityWorkspacePath?: string;
    connectivityWorkspaceRequired?: boolean;
    connectivityUnavailableMessage?: string;
}) {
    const { providerSettingsService } = useServices();
    const providerSettingsRead = useProviderSettingsServiceView(providerSettingsService);
    const providerSettingsView = providerSettingsRead.state.status === "ready" ? providerSettingsRead.state.view : null;
    const effectiveModelProviders = useMemo(() => resolveProviderSettingsFormProviders({ view: providerSettingsView, }), [providerSettingsView]);
    const providerOrdering = useMemo(() => resolveProviderOrdering({ view: providerSettingsView, providers: effectiveModelProviders, }), [effectiveModelProviders, providerSettingsView]);
    const commitProviderSettingsView = useCallback((view: ProviderSettingsView): void => {
        providerSettingsRead.commit(view);
    }, [providerSettingsRead.commit]);
    const [refreshing, setRefreshing] = useState(false);
    const latestRefreshTokenRef = useRef(0);
    const refresh = useCallback(async () => {
        const refreshToken = latestRefreshTokenRef.current + 1;
        latestRefreshTokenRef.current = refreshToken;
        setRefreshing(true);
        try {
            const view = await withDeadline(providerSettingsService.refresh("settings-manual"), REFRESH_TIMEOUT_MS, () => new Error(`模型供应商刷新超过 ${REFRESH_TIMEOUT_MS}ms 未返回`));
            commitProviderSettingsView(view);
        }
        catch (err) {
            logger.error("[useModelProviders] \u52A0\u8F7D\u6A21\u578B\u4F9B\u5E94\u5546\u5931\u8D25", err);
        }
        finally {
            if (refreshToken === latestRefreshTokenRef.current) {
                setRefreshing(false);
            }
        }
    }, [commitProviderSettingsView, providerSettingsService]);
    const saveProvider = useCallback(async (provider: ProviderSettingsFormProvider) => {
        const savedView = await persistPersonalProvider({ provider, providerSettingsService });
        commitProviderSettingsView(savedView);
        return projectProviderSettingsViewToFormProviders(savedView);
    }, [commitProviderSettingsView, providerSettingsService]);
    const createPersonalProvider = useCallback(async (input?: Parameters<typeof providerSettingsService.createPersonalProvider>[0]) => {
        const created = await providerSettingsService.createPersonalProvider(input);
        commitProviderSettingsView(created.view);
        return created;
    }, [commitProviderSettingsView, providerSettingsService]);
    const addPersonalModel = useCallback((providerId: string, modelId: string, config: ProviderSettingsFormProvider["models"][number]["personalConfig"], useRecommendedConfig?: boolean) => providerSettingsService
        .addPersonalModel(providerId, modelId, config, useRecommendedConfig)
        .then((view) => {
        commitProviderSettingsView(view);
        return view;
    }), [commitProviderSettingsView, providerSettingsService]);
    const savePersonalModelDraft = useCallback(async (input: Parameters<typeof providerSettingsService.savePersonalModelDraft>[0]) => {
        const view = await providerSettingsService.savePersonalModelDraft(input);
        commitProviderSettingsView(view);
        return view;
    }, [commitProviderSettingsView, providerSettingsService]);
    const setPersonalModelEnabled = useCallback(async (providerId: string, modelId: string, enabled: boolean) => {
        const view = await providerSettingsService.setPersonalModelEnabled(providerId, modelId, enabled);
        commitProviderSettingsView(view);
        return view;
    }, [commitProviderSettingsView, providerSettingsService]);
    const deletePersonalModel = useCallback(async (providerId: string, modelId: string) => {
        const view = await providerSettingsService.deletePersonalModel(providerId, modelId);
        commitProviderSettingsView(view);
        return view;
    }, [commitProviderSettingsView, providerSettingsService]);
    const deleteProvider = useCallback(async (id: string) => {
        const view = await persistPersonalProviderDeletion({ providerId: id, providerSettingsService, });
        commitProviderSettingsView(view);
    }, [commitProviderSettingsView, providerSettingsService]);
    const reorderProviderModels = useCallback(async (providerId: string, modelIds: readonly string[]) => {
        const view = await providerSettingsService.reorderPersonalModels(providerId, modelIds);
        commitProviderSettingsView(view);
    }, [commitProviderSettingsView, providerSettingsService]);
    const saveDisplayOrder = useCallback(async (state: ProviderOrderView) => {
        const normalizedState: ProviderOrderView = { providerIds: [...new Set(state.providerIds.map((id) => id.trim()).filter(Boolean))], };
        try {
            const view = await persistProviderDisplayOrder({ state: normalizedState, providerSettingsService, });
            commitProviderSettingsView(view);
        }
        catch (err) {
            logger.warn("[useModelProviders] \u4FDD\u5B58 Personal Provider \u987A\u5E8F\u5931\u8D25", err);
            throw err;
        }
    }, [commitProviderSettingsView, providerSettingsService]);
    const testModelConnectivity = useCallback(async (providerId: string, modelId: string, options?: ModelConnectivityOptions): Promise<ModelConnectivityResult> => {
        const connectivityWorkspacePath = target.connectivityWorkspacePath?.trim();
        if (!connectivityWorkspacePath &&
            (target.connectivityWorkspaceRequired || target.workspaceIdentity?.trim())) {
            return {
                success: false,
                error: {
                    message: target.connectivityUnavailableMessage ??
                        "A local workspace is unavailable for connectivity testing.",
                },
            };
        }
        return providerSettingsService.testModelConnectivity({
            workspacePath: connectivityWorkspacePath || target.workspacePath,
            providerId,
            modelId,
            ...(options?.mode ? { mode: options.mode } : {}),
        });
    }, [
        providerSettingsService,
        target.connectivityUnavailableMessage,
        target.connectivityWorkspacePath,
        target.connectivityWorkspaceRequired,
        target.workspacePath,
        target.workspaceIdentity,
    ]);
    const listRemoteModels = useCallback((providerId: string) => providerSettingsService.listRemoteModels(providerId), [providerSettingsService]);
    const probeApiKeys = useCallback((providerId: string, keyIds?: readonly string[], options?: ProviderApiKeyProbeRunOptions) => probeProviderApiKeys(providerSettingsService, providerId, keyIds, options), [providerSettingsService]);
    return {
        modelProviders: effectiveModelProviders,
        providerTemplates: providerSettingsView?.providerTemplates ?? [],
        displayOrder: providerOrdering.displayOrder,
        reorderableProviderIds: providerOrdering.reorderableProviderIds,
        loading: providerSettingsRead.state.status === "loading",
        loadError: providerSettingsRead.state.status === "error" ? providerSettingsRead.state.error : null,
        reload: providerSettingsRead.reload,
        refreshing,
        refresh,
        saveProvider,
        createPersonalProvider,
        addPersonalModel,
        savePersonalModelDraft,
        setPersonalModelEnabled,
        deletePersonalModel,
        deleteProvider,
        reorderProviderModels,
        saveDisplayOrder,
        testModelConnectivity,
        listRemoteModels,
        probeApiKeys,
        providerSettingsView,
    };
}
