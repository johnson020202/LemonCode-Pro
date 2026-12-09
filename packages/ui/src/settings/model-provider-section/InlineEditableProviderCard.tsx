import type { ProviderApiKeyProbeRunOptions } from "@/hooks/providerApiKeyProbe.js";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getProviderFormApiKey, getProviderFormApiKeys, getProviderFormLabel, type ProviderSettingsFormProvider, type ProviderSettingsFormModel } from "@/lib/providerSettingsFormTypes.js";
import type { ModelConnectivityResult } from "@lcode/shared";
import type { ProviderApiKeyProbeResult } from "@lcode/services";
import type { ModelConnectivityOptions, TestProviderModelConnectivity } from "@/hooks/useModelProviders.js";
import { isApiKeyAccess, type ProviderApiKey, type ProviderApiType, type SavePersonalModelDraftInput } from "@lcode/provider";
import { logger } from "@/logger.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { Switch } from "@/components/ui/switch.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { isImeComposingKeyEvent } from "@/lib/imeComposition.js";
import { applyProviderApiKeysToDraft, resolvePendingProviderDraftSave, type ProviderDraftValues } from "./ProviderDraftSave.js";
import { ProviderApiKeySection, ProviderCardHeader, ProviderConnectionSection, ProviderModelsSection, type ProviderModelMutationOptions } from "./ProviderCardSections.js";
import { resolveModelProviderDisplayName } from "./constants.js";
import { useProviderDetailFeedback } from "./ProviderDetailFeedback.js";
import { useIdleTrigger } from "./useIdleTrigger.js";
import { useOptimisticReorder } from "./useOptimisticReorder.js";
type ProviderNameEditKeyAction = "commit" | "cancel";
type ProviderDraftCleanupAction = "commit" | "skip-delete";
interface ProviderSaveNotificationTarget { modelId?: string; operation?: "delete"; draftOwnsRetry?: boolean; }
function shouldApplyProviderSaveCompletion(currentRevision: number, completedRevision: number): boolean {
    return currentRevision === completedRevision;
}
function resolveProviderDraftCleanupAction({ deleteRequested, }: { deleteRequested: boolean; }): ProviderDraftCleanupAction {
    return deleteRequested ? "skip-delete" : "commit";
}
function isPromiseLike(value: unknown): value is PromiseLike<void> {
    return (typeof value === "object" &&
        value !== null &&
        "then" in value &&
        typeof (value as { then?: unknown; }).then === "function");
}
function runProviderDeleteWithDraftCleanupGuard({ deleteRequestedRef, onDelete, }: { deleteRequestedRef: { current: boolean; }; onDelete?: () => void | Promise<void>; }) {
    if (!onDelete) {
        return;
    }
    deleteRequestedRef.current = true;
    try {
        const result = onDelete();
        if (isPromiseLike(result)) {
            void Promise.resolve(result)
                .catch(() => undefined)
                .finally(() => {
                deleteRequestedRef.current = false;
            });
            return;
        }
    }
    catch (error) {
        deleteRequestedRef.current = false;
        throw error;
    }
    deleteRequestedRef.current = false;
}
function resolveProviderNameEditKeyAction(event: { key: string; compositionActive?: boolean; isComposing?: boolean; nativeEvent?: { isComposing?: boolean; }; }): ProviderNameEditKeyAction | null {
    if (isImeComposingKeyEvent(event)) {
        return null;
    }
    if (event.key === "Enter") {
        return "commit";
    }
    if (event.key === "Escape") {
        return "cancel";
    }
    return null;
}
function resolveVisibleProviderModelsForEdit(provider: ProviderSettingsFormProvider): ProviderSettingsFormModel[] {
    return provider.models.map((model) => structuredClone(model));
}
function projectModelsToOrder(models: readonly ProviderSettingsFormModel[], modelIds: readonly string[]): ProviderSettingsFormModel[] {
    const byId = new Map(models.map((model) => [model.modelId, model]));
    const ordered = modelIds.flatMap((modelId) => {
        const model = byId.get(modelId);
        return model ? [model] : [];
    });
    const orderedIds = new Set(ordered.map((model) => model.modelId));
    return [...ordered, ...models.filter((model) => !orderedIds.has(model.modelId))];
}
export function InlineEditableProviderCard({ provider, onSave, onAddPersonalModel, onSavePersonalModelDraft, onSetPersonalModelEnabled, onDeletePersonalModel, onDelete, onTestModel, onListRemoteModels, onProbeApiKeys, onReorderModelIds, readOnlyEndpoints, presetApiKeyUrl, onOpenPresetApiKey, statusSection, nameEditable, headerVisible = true, headerActionsVisible, settingsRevision, }: {
    provider: ProviderSettingsFormProvider;
    onSave: (config: ProviderSettingsFormProvider) => void | Promise<void>;
    onAddPersonalModel?: (providerId: string, modelId: string, config: ProviderSettingsFormModel["personalConfig"], useRecommendedConfig?: boolean) => Promise<unknown>;
    onSavePersonalModelDraft?: (input: SavePersonalModelDraftInput) => Promise<unknown>;
    onSetPersonalModelEnabled?: (providerId: string, modelId: string, enabled: boolean) => Promise<unknown>;
    onDeletePersonalModel?: (providerId: string, modelId: string) => Promise<unknown>;
    onDelete?: () => void | Promise<void>;
    onTestModel?: TestProviderModelConnectivity;
    onListRemoteModels?: (providerId: string) => Promise<readonly string[]>;
    onProbeApiKeys?: (providerId: string, keyIds: readonly string[], options?: ProviderApiKeyProbeRunOptions) => Promise<readonly ProviderApiKeyProbeResult[]>;
    onReorderModelIds?: (modelIds: string[]) => Promise<void>;
    readOnlyEndpoints?: boolean;
    presetApiKeyUrl?: string;
    onOpenPresetApiKey?: () => void;
    statusSection?: ReactNode;
    nameEditable?: boolean;
    headerVisible?: boolean;
    headerActionsVisible?: boolean;
    settingsRevision?: number;
}) {
    const { intl } = useLCodeIntl();
    const { dismissFeedback, showFeedback } = useProviderDetailFeedback();
    const [editingName, setEditingName] = useState(false);
    const [nameValue, setNameValue] = useState(getProviderFormLabel(provider));
    const [apiFormat, setApiFormat] = useState<ProviderApiType>(provider.config.api?.type ?? "openai-chat-completions");
    const [baseUrlValue, setBaseUrlValue] = useState(provider.config.api?.baseUrl ?? "");
    const [savingEnabled, setSavingEnabled] = useState(false);
    const authoritativeModels = useMemo(() => resolveVisibleProviderModelsForEdit(provider), [provider]);
    const authoritativeModelIds = useMemo(() => authoritativeModels.map((model) => model.modelId), [authoritativeModels]);
    const reorderModelIdsTargetRef = useRef(onReorderModelIds);
    reorderModelIdsTargetRef.current = onReorderModelIds;
    const nameInputRef = useRef<HTMLInputElement | null>(null);
    const nameCompositionActiveRef = useRef(false);
    const nameEditProviderIdRef = useRef<string | null>(null);
    const technicalInputCompositionActiveRef = useRef(false);
    const deleteRequestedRef = useRef(false);
    const selfSaveRequestedRef = useRef(false);
    const providerIdRef = useRef(provider.providerId);
    const dirtyProviderFieldsRef = useRef(new Set<keyof ProviderDraftValues>());
    const draftRevisionRef = useRef(0);
    const lastSubmittedDraftSignatureRef = useRef<string | null>(null);
    const providerDisplayName = resolveModelProviderDisplayName(provider);
    const saveNotificationRef = useRef({
        providerId: provider.providerId,
        providerDisplayName,
        formatMessage: intl.formatMessage,
        dismissFeedback,
        showFeedback,
    });
    saveNotificationRef.current = {
        providerId: provider.providerId,
        providerDisplayName,
        formatMessage: intl.formatMessage,
        dismissFeedback,
        showFeedback,
    };
    const draftRef = useRef<ProviderDraftValues>({
        nameValue: getProviderFormLabel(provider),
        apiFormat: provider.config.api?.type ?? "openai-chat-completions",
        baseUrlValue: provider.config.api?.baseUrl ?? "",
        apiKeyValue: getProviderFormApiKey(provider),
    });
    useEffect(() => {
        const resolvedApiFormat = provider.config.api?.type ?? "openai-chat-completions";
        const resolvedBaseUrl = provider.config.api?.baseUrl ?? "";
        const resolvedApiKey = getProviderFormApiKey(provider);
        const resolvedLabel = getProviderFormLabel(provider);
        if (providerIdRef.current !== provider.providerId) {
            providerIdRef.current = provider.providerId;
            nameEditProviderIdRef.current = null;
            nameCompositionActiveRef.current = false;
            setEditingName(false);
            draftRevisionRef.current += 1;
            dirtyProviderFieldsRef.current.clear();
            lastSubmittedDraftSignatureRef.current = null;
        }
        const syncField = <TKey extends keyof ProviderDraftValues>(key: TKey, value: ProviderDraftValues[TKey], apply: (next: ProviderDraftValues[TKey]) => void) => {
            if (dirtyProviderFieldsRef.current.has(key) && draftRef.current[key] !== value)
                return;
            dirtyProviderFieldsRef.current.delete(key);
            draftRef.current[key] = value;
            apply(value);
        };
        syncField("nameValue", resolvedLabel, setNameValue);
        syncField("apiFormat", resolvedApiFormat, setApiFormat);
        syncField("baseUrlValue", resolvedBaseUrl, setBaseUrlValue);
        syncField("apiKeyValue", resolvedApiKey, () => undefined);
    }, [provider]);
    const markDraftDirty = useCallback((field: keyof ProviderDraftValues) => {
        dirtyProviderFieldsRef.current.add(field);
        selfSaveRequestedRef.current = false;
        draftRevisionRef.current += 1;
        saveNotificationRef.current.dismissFeedback(`provider-save:${providerIdRef.current}`);
    }, []);
    const runSaveOperation = useCallback(async (operation: () => Promise<void>, target: ProviderSaveNotificationTarget = {}) => {
        selfSaveRequestedRef.current = true;
        const revision = draftRevisionRef.current + 1;
        draftRevisionRef.current = revision;
        const notification = saveNotificationRef.current;
        const dedupeKey = target.modelId
            ? `model-save:${notification.providerId}:${target.modelId}`
            : `provider-save:${notification.providerId}`;
        const messageValues = { provider: notification.providerDisplayName, model: target.modelId ?? "", };
        const messageIds = target.modelId
            ? target.operation === "delete"
                ? {
                    pending: "settings.modelProvider.modelDeleting",
                    success: "settings.modelProvider.modelDeleteSuccess",
                    failure: "settings.modelProvider.modelDeleteFailure",
                }
                : {
                    pending: "settings.modelProvider.modelSaving",
                    success: "settings.modelProvider.modelSaveSuccess",
                    failure: "settings.modelProvider.modelSaveFailure",
                }
            : {
                pending: "settings.modelProvider.providerSaving",
                success: "settings.modelProvider.providerSaveSuccess",
                failure: "settings.modelProvider.providerSaveFailure",
            };
        notification.showFeedback({
            key: dedupeKey,
            message: notification.formatMessage({ id: messageIds.pending, }, messageValues),
            state: "pending",
            durationMs: 0,
        });
        try {
            await operation();
            if (!shouldApplyProviderSaveCompletion(draftRevisionRef.current, revision))
                return;
            notification.showFeedback({
                key: dedupeKey,
                message: notification.formatMessage({ id: messageIds.success, }, messageValues),
                state: "success",
            });
        }
        catch (error) {
            selfSaveRequestedRef.current = false;
            if (shouldApplyProviderSaveCompletion(draftRevisionRef.current, revision)) {
                notification.showFeedback({
                    key: dedupeKey,
                    message: notification.formatMessage({ id: messageIds.failure, }, { ...messageValues, error: error instanceof Error ? error.message : String(error), }),
                    state: "failure",
                    durationMs: 8000,
                    ...(target.draftOwnsRetry
                        ? {}
                        : {
                            actionLabel: notification.formatMessage({ id: "common.retry" }),
                            onAction: () => {
                                void runSaveOperation(operation, target).catch(() => undefined);
                            },
                        }),
                    dismissible: true,
                    dismissLabel: notification.formatMessage({ id: "common.close" }),
                });
            }
            throw error;
        }
    }, []);
    const runSilentSaveOperation = useCallback(async (operation: () => Promise<void>) => {
        selfSaveRequestedRef.current = true;
        draftRevisionRef.current += 1;
        try {
            await operation();
        }
        catch (error) {
            selfSaveRequestedRef.current = false;
            throw error;
        }
    }, []);
    const persistModelOrder = useCallback(async (modelIds: readonly string[]) => {
        const target = reorderModelIdsTargetRef.current;
        if (!target)
            throw new Error("\u5F53\u524D\u8BBE\u7F6E\u5165\u53E3\u672A\u88C5\u914D Model \u8C03\u5E8F\u80FD\u529B");
        await runSaveOperation(async () => {
            await target([...modelIds]);
        });
    }, [provider.providerId, runSaveOperation]);
    const optimisticModelOrder = useOptimisticReorder({ authoritativeIds: authoritativeModelIds, persist: persistModelOrder, });
    const models = useMemo(() => projectModelsToOrder(authoritativeModels, optimisticModelOrder.renderedIds), [authoritativeModels, optimisticModelOrder.renderedIds]);
    const saveProviderWithCleanupGuard = useCallback(async (nextProvider: ProviderSettingsFormProvider, onFailure?: () => void): Promise<void> => {
        const operation = async () => {
            await onSave(nextProvider);
        };
        await runSaveOperation(operation).catch((error) => {
            logger.warn("[ModelProviderSection] \u81EA\u52A8\u4FDD\u5B58 Provider \u8349\u7A3F\u5931\u8D25", { providerId: provider.providerId, error, });
            onFailure?.();
            throw error;
        });
    }, [onSave, provider.providerId, runSaveOperation]);
    const cancelIdleDraftSaveRef = useRef<() => void>(() => undefined);
    const commitPendingDraft = useCallback(async (reason: string, nameConfirmed = false): Promise<void> => {
        cancelIdleDraftSaveRef.current();
        const nextProvider = resolvePendingProviderDraftSave({ provider, draft: draftRef.current, readOnlyEndpoints, nameConfirmed, now: Date.now, });
        if (!nextProvider) {
            return;
        }
        const signature = JSON.stringify({ ...draftRef.current, nameValue: nameConfirmed ? draftRef.current.nameValue : getProviderFormLabel(provider), });
        if (lastSubmittedDraftSignatureRef.current === signature)
            return;
        lastSubmittedDraftSignatureRef.current = signature;
        logger.info("[ModelProviderSection] \u5207\u6362\u524D\u4FDD\u5B58\u672A\u63D0\u4EA4\u7684\u4F9B\u5E94\u5546\u8349\u7A3F", { providerId: provider.providerId, reason, });
        await saveProviderWithCleanupGuard(nextProvider, () => {
            if (lastSubmittedDraftSignatureRef.current === signature) {
                lastSubmittedDraftSignatureRef.current = null;
            }
        });
    }, [provider, readOnlyEndpoints, saveProviderWithCleanupGuard]);
    const idleDraftSave = useIdleTrigger(() => {
        void commitPendingDraft("idle").catch(() => undefined);
    });
    cancelIdleDraftSaveRef.current = idleDraftSave.cancel;
    const scheduleIdleDraftSave = idleDraftSave.schedule;
    const cancelIdleDraftSave = idleDraftSave.cancel;
    const handleProviderEnabledChange = async (enabled: boolean) => {
        if (savingEnabled)
            return;
        cancelIdleDraftSave();
        setSavingEnabled(true);
        const draft = resolvePendingProviderDraftSave({ provider, draft: draftRef.current, readOnlyEndpoints, now: Date.now, }) ?? provider;
        try {
            await saveProviderWithCleanupGuard({ ...draft, enabledUpdate: enabled });
        }
        catch {
        }
        finally {
            setSavingEnabled(false);
        }
    };
    useEffect(() => {
        return () => {
            cancelIdleDraftSave();
            const cleanupAction = resolveProviderDraftCleanupAction({ deleteRequested: deleteRequestedRef.current, });
            if (cleanupAction === "skip-delete") {
                logger.info("[ModelProviderSection] \u5220\u9664\u4E2D\u7684\u4F9B\u5E94\u5546\u8DF3\u8FC7 cleanup \u8349\u7A3F\u4FDD\u5B58", { providerId: provider.providerId, });
                return;
            }
            if (selfSaveRequestedRef.current) {
                selfSaveRequestedRef.current = false;
                logger.info("[ModelProviderSection] \u5185\u90E8\u4FDD\u5B58\u89E6\u53D1\u7684\u5237\u65B0\u8DF3\u8FC7 cleanup \u8349\u7A3F\u4FDD\u5B58", { providerId: provider.providerId, });
                return;
            }
            void commitPendingDraft("cleanup").catch(() => undefined);
        };
    }, [cancelIdleDraftSave, commitPendingDraft, provider.providerId]);
    const handleNameValueChange = useCallback((value: string) => {
        markDraftDirty("nameValue");
        draftRef.current.nameValue = value;
        setNameValue(value);
    }, [markDraftDirty]);
    const handleBaseUrlValueChange = useCallback((value: string) => {
        markDraftDirty("baseUrlValue");
        draftRef.current.baseUrlValue = value;
        setBaseUrlValue(value);
        scheduleIdleDraftSave();
    }, [markDraftDirty, scheduleIdleDraftSave]);
    const handleNameBlur = useCallback(() => {
        if (nameEditProviderIdRef.current !== provider.providerId)
            return;
        nameEditProviderIdRef.current = null;
        setEditingName(false);
        const trimmed = draftRef.current.nameValue.trim();
        const currentLabel = getProviderFormLabel(provider);
        if (trimmed && trimmed !== currentLabel) {
            void commitPendingDraft("name-blur", true).catch(() => undefined);
        }
        else {
            draftRef.current.nameValue = currentLabel;
            setNameValue(currentLabel);
            dirtyProviderFieldsRef.current.delete("nameValue");
        }
    }, [commitPendingDraft, provider]);
    const handleNameKeyDown = useCallback((event: React.KeyboardEvent) => {
        const action = resolveProviderNameEditKeyAction({ key: event.key, compositionActive: nameCompositionActiveRef.current, nativeEvent: event.nativeEvent, });
        if (action === "commit") {
            event.preventDefault();
            (event.target as HTMLInputElement).blur();
        }
        else if (action === "cancel") {
            event.preventDefault();
            nameEditProviderIdRef.current = null;
            nameCompositionActiveRef.current = false;
            const label = getProviderFormLabel(provider);
            draftRef.current.nameValue = label;
            dirtyProviderFieldsRef.current.delete("nameValue");
            setNameValue(label);
            setEditingName(false);
        }
    }, [provider]);
    const handleStartEditName = useCallback(() => {
        nameEditProviderIdRef.current = provider.providerId;
        nameCompositionActiveRef.current = false;
        setEditingName(true);
        requestAnimationFrame(() => nameInputRef.current?.focus());
    }, [provider.providerId]);
    const saveConnection = useCallback(() => void commitPendingDraft("connection-blur").catch(() => undefined), [commitPendingDraft]);
    const handleApiFormatChange = useCallback((value: ProviderApiType) => {
        markDraftDirty("apiFormat");
        draftRef.current.apiFormat = value;
        setApiFormat(value);
        void commitPendingDraft("api-format-change").catch(() => undefined);
    }, [commitPendingDraft, markDraftDirty]);
    const handleSaveApiKeys = useCallback(async (apiKeys: readonly ProviderApiKey[]) => {
        const access = provider.config.access;
        if (!isApiKeyAccess(access))
            throw new Error("\u5F53\u524D\u4F9B\u5E94\u5546\u4E0D\u4F7F\u7528 API Key");
        const pending = resolvePendingProviderDraftSave({ provider, draft: draftRef.current, readOnlyEndpoints, now: Date.now, }) ?? provider;
        const primaryApiKey = apiKeys.find((key) => key.enabled !== false)?.apiKey ?? null;
        await saveProviderWithCleanupGuard(applyProviderApiKeysToDraft(pending, apiKeys));
        draftRef.current.apiKeyValue = primaryApiKey ?? "";
        dirtyProviderFieldsRef.current.delete("apiKeyValue");
    }, [provider, readOnlyEndpoints, saveProviderWithCleanupGuard]);
    const handleTextCommitKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== "Enter") {
            return;
        }
        if (isImeComposingKeyEvent({ compositionActive: technicalInputCompositionActiveRef.current, nativeEvent: event.nativeEvent, })) {
            return;
        }
        event.currentTarget.blur();
    }, []);
    const handleTechnicalInputCompositionStart = useCallback(() => {
        technicalInputCompositionActiveRef.current = true;
    }, []);
    const handleTechnicalInputCompositionEnd = useCallback(() => {
        technicalInputCompositionActiveRef.current = false;
    }, []);
    const handleTestModel = useCallback(async (model: string, options?: ModelConnectivityOptions): Promise<ModelConnectivityResult> => {
        if (!onTestModel) {
            return Promise.resolve({ success: false, error: { message: "Model connectivity test is unavailable" }, });
        }
        await commitPendingDraft("connectivity-test");
        return onTestModel(provider.providerId, model, options);
    }, [commitPendingDraft, onTestModel, provider.providerId]);
    const handleListRemoteModels = useCallback(async () => {
        if (!onListRemoteModels)
            throw new Error("\u5F53\u524D\u8BBE\u7F6E\u5165\u53E3\u672A\u88C5\u914D\u6A21\u578B\u540C\u6B65\u80FD\u529B");
        await commitPendingDraft("sync-models");
        return onListRemoteModels(provider.providerId);
    }, [commitPendingDraft, onListRemoteModels, provider.providerId]);
    const handleModelCommit = useCallback(async (originalModelId: string, nextModel: ProviderSettingsFormModel, basedOnRevision: number): Promise<void> => {
        const trimmed = nextModel.modelId.trim();
        const index = models.findIndex((model) => model.modelId === originalModelId);
        const currentModel = models[index];
        if (!currentModel || !trimmed || !onSavePersonalModelDraft) {
            throw new Error("\u5F53\u524D\u8BBE\u7F6E\u5165\u53E3\u672A\u88C5\u914D\u539F\u5B50 Model Draft \u4FDD\u5B58\u80FD\u529B");
        }
        const next = [...models];
        next[index] = { ...nextModel, modelId: trimmed, hasPersonalConfig: true };
        if (JSON.stringify(next) === JSON.stringify(models)) {
            return;
        }
        await runSaveOperation(async () => {
            await onSavePersonalModelDraft({
                providerId: provider.providerId,
                originalModelId: currentModel.modelId,
                nextModelId: trimmed,
                personalConfig: structuredClone(nextModel.personalConfig),
                ...(nextModel.useRecommendedConfig === undefined
                    ? {}
                    : { useRecommendedConfig: nextModel.useRecommendedConfig }),
                basedOnRevision,
            });
        }, { modelId: trimmed, draftOwnsRetry: true });
    }, [models, onSavePersonalModelDraft, provider.providerId, runSaveOperation]);
    const handleDeleteModel = useCallback(async (modelId: string, options?: ProviderModelMutationOptions): Promise<void> => {
        const index = models.findIndex((model) => model.modelId === modelId);
        const model = models[index];
        if (!model) {
            return;
        }
        const operation = async () => {
            if (!onDeletePersonalModel)
                throw new Error("\u5F53\u524D\u8BBE\u7F6E\u5165\u53E3\u672A\u88C5\u914D Personal Model \u5220\u9664\u80FD\u529B");
            await onDeletePersonalModel(provider.providerId, model.modelId);
        };
        const saving = options?.silentFeedback
            ? runSilentSaveOperation(operation)
            : runSaveOperation(operation, { modelId: model.modelId, operation: "delete" });
        await saving.catch((error) => {
            logger.warn("[ModelProviderSection] \u5220\u9664 Personal Model \u5931\u8D25", { providerId: provider.providerId, modelId: model.modelId, error, });
            throw error;
        });
    }, [models, onDeletePersonalModel, provider.providerId, runSaveOperation, runSilentSaveOperation]);
    const handleModelEnabledChange = useCallback(async (modelId: string, enabled: boolean, options?: ProviderModelMutationOptions) => {
        if (!onSetPersonalModelEnabled)
            throw new Error("\u5F53\u524D\u8BBE\u7F6E\u5165\u53E3\u672A\u88C5\u914D Model \u542F\u505C\u80FD\u529B");
        const operation = () => onSetPersonalModelEnabled(provider.providerId, modelId, enabled).then(() => undefined);
        if (options?.silentFeedback)
            await runSilentSaveOperation(operation);
        else
            await runSaveOperation(operation, { modelId });
    }, [onSetPersonalModelEnabled, provider.providerId, runSaveOperation, runSilentSaveOperation]);
    const handleAddModel = useCallback(async (model: ProviderSettingsFormModel, options?: ProviderModelMutationOptions) => {
        if (!onAddPersonalModel)
            throw new Error("\u5F53\u524D\u8BBE\u7F6E\u5165\u53E3\u672A\u88C5\u914D Personal Model \u6DFB\u52A0\u80FD\u529B");
        const added = { ...model, modelId: model.modelId.trim(), hasPersonalConfig: true };
        if (!added.modelId)
            return;
        const operation = async () => {
            await onAddPersonalModel(provider.providerId, added.modelId, structuredClone(added.personalConfig), added.useRecommendedConfig);
        };
        if (options?.silentFeedback)
            await runSilentSaveOperation(operation);
        else {
            await runSaveOperation(operation, { modelId: added.modelId, draftOwnsRetry: true, });
        }
    }, [onAddPersonalModel, provider.providerId, runSaveOperation, runSilentSaveOperation]);
    const handleReorderModelIds = useCallback((modelIds: string[]) => {
        if (!onReorderModelIds)
            return;
        void optimisticModelOrder.commit(modelIds).catch((error) => {
            logger.warn("[ModelProviderSection] \u4FDD\u5B58 Personal Model \u987A\u5E8F\u5931\u8D25", { providerId: provider.providerId, error, });
        });
    }, [onReorderModelIds, optimisticModelOrder, provider.providerId]);
    const handleDeleteProvider = useCallback(() => {
        runProviderDeleteWithDraftCleanupGuard({ deleteRequestedRef, onDelete, });
    }, [onDelete]);
    const headerProviderName = providerDisplayName;
    const isAccountProvider = provider.config.access?.type === "zhipu-account";
    const isApiKeyProvider = isApiKeyAccess(provider.config.access);
    const effectiveHeaderVisible = headerVisible && statusSection === undefined;
    return (<div className="space-y-3">
      {effectiveHeaderVisible ? (<ProviderCardHeader providerName={headerProviderName} logo={provider.config.logo} editingName={editingName} nameValue={nameValue} nameInputRef={nameInputRef} nameEditable={nameEditable} onNameChange={handleNameValueChange} onNameBlur={handleNameBlur} onNameKeyDown={handleNameKeyDown} onNameCompositionStart={() => {
                nameCompositionActiveRef.current = true;
            }} onNameCompositionEnd={() => {
                nameCompositionActiveRef.current = false;
            }} onStartEditName={handleStartEditName} onDelete={onDelete ? handleDeleteProvider : undefined} actionsVisible={headerActionsVisible} providerToggle={isAccountProvider ? undefined : (<ControlHintTooltip standalone title={intl.formatMessage({
                    id: provider.enabled
                        ? "settings.modelProvider.disableProvider"
                        : "settings.modelProvider.enableProvider",
                })}>
                
                <span className="inline-flex">
                  <Switch className="after:-inset-x-1" data-testid="model-provider-enabled-switch" aria-label={intl.formatMessage({
                    id: provider.enabled
                        ? "settings.modelProvider.disableProvider"
                        : "settings.modelProvider.enableProvider",
                })} checked={provider.enabled} disabled={savingEnabled} onCheckedChange={(enabled) => {
                    void handleProviderEnabledChange(enabled);
                }}/>
                </span>
              </ControlHintTooltip>)}/>) : null}
      {statusSection}
      <div className="space-y-3">
        {isAccountProvider ? null : (<ProviderConnectionSection provider={provider} readOnly={readOnlyEndpoints} apiFormat={apiFormat} baseUrlValue={baseUrlValue} onApiFormatChange={handleApiFormatChange} onBaseUrlChange={handleBaseUrlValueChange} onBaseUrlBlur={saveConnection} onBaseUrlKeyDown={handleTextCommitKeyDown} onBaseUrlCompositionStart={handleTechnicalInputCompositionStart} onBaseUrlCompositionEnd={handleTechnicalInputCompositionEnd}/>)}
        {isApiKeyProvider ? (<ProviderApiKeySection providerId={provider.providerId} apiKeys={getProviderFormApiKeys(provider)} apiKeySummary={provider.apiKeySummary} apiKeysOmitted={provider.apiKeysOmitted} readOnly={readOnlyEndpoints} presetApiKeyUrl={presetApiKeyUrl} onOpenPresetApiKey={onOpenPresetApiKey} onSaveApiKeys={handleSaveApiKeys} onProbeApiKeys={(keyIds, options) => {
                if (!onProbeApiKeys)
                    throw new Error("\u5F53\u524D\u8BBE\u7F6E\u5165\u53E3\u672A\u88C5\u914D API Key \u68C0\u6D4B\u80FD\u529B");
                return onProbeApiKeys(provider.providerId, keyIds, options);
            }}/>) : null}
        <ProviderModelsSection key={provider.providerId} providerId={provider.providerId} providerName={getProviderFormLabel(provider)} providerEnabled={provider.enabled} providerAccess={provider.config.access} models={models} onTestModel={onTestModel ? handleTestModel : undefined} onModelCommit={handleModelCommit} onModelEnabledChange={handleModelEnabledChange} onDeleteModel={handleDeleteModel} onAddModel={handleAddModel} onListRemoteModels={onListRemoteModels ? handleListRemoteModels : undefined} onReorderModelIds={onReorderModelIds ? handleReorderModelIds : undefined} settingsRevision={settingsRevision ?? 0}/>
      </div>
    </div>);
}
