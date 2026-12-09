import { normalizeModelSelection, type ModelSelection } from "@lcode/provider";
import { SESSION_ENTRY_MODEL_SELECTION, traceContextToLogContext } from "@lcode/contracts";
import type { ProviderRegistryModelSource } from "./provider-registry-model-runtime.js";
import { completeAuxiliaryRegistryModelSelection, getRegistryBackedModel, listRegistryBackedModels, requireRegistryThoughtLevel, resolveRegistryModelSelection, resolveRegistryOwnedModelSelection, resolveRegistryOwnedSelection, resolveRegistryThoughtLevel, type ResolvedRegistrySelection } from "./provider-registry-selection.js";
import type { LCodeApp } from "./types.js";
import type { CreateSessionFacadeDeps } from "./session-facade-types.js";
type SessionModelDeps = Pick<CreateSessionFacadeDeps, "runtime" | "providerRegistry" | "temporaryModelFactory" | "configuredDefaultModelSelection" | "sessionStore" | "sessionId" | "traceContext" | "logger">;
export function createSessionModelFacade(deps: SessionModelDeps): Pick<LCodeApp, "getModel" | "getDefaultThoughtLevel" | "getThoughtLevel" | "listModels" | "getCurrentModelOption" | "getModelOption" | "listThoughtLevels" | "generateWorkspaceText" | "testModelConnectivity" | "setModel" | "setThoughtLevel"> {
    const currentRegistrySelection = (): { owned: false; } | { owned: true; registry: ProviderRegistryModelSource; selection?: ResolvedRegistrySelection; } => {
        const registry = deps.providerRegistry;
        const selection = deps.runtime.getSessionModelSelection();
        if (!selection)
            return { owned: false };
        const { providerId } = selection;
        if (!registry.getProvider(providerId))
            return { owned: false };
        const resolved = resolveRegistryModelSelection(registry, selection);
        return resolved ? { owned: true, registry, selection: resolved } : { owned: true, registry };
    };
    return {
        getModel: () => formatLegacyRuntimeModelValue(deps.runtime.getSessionModelSelection()),
        getDefaultThoughtLevel: () => {
            const registryState = currentRegistrySelection();
            return registryState.owned
                ? resolveRegistryThoughtLevel(registryState.selection)
                : deps.runtime.getSessionModelSelection()?.options?.reasoningLevel;
        },
        getThoughtLevel: () => deps.runtime.getSessionModelSelection()?.options?.reasoningLevel,
        listModels: () => {
            return listRegistryBackedModels(deps.providerRegistry);
        },
        getCurrentModelOption: () => {
            const selection = deps.runtime.getSessionModelSelection();
            return selection && getRegistryBackedModel(deps.providerRegistry, selection);
        },
        getModelOption: (selection) => getRegistryBackedModel(deps.providerRegistry, selection),
        listThoughtLevels: () => {
            const registryState = currentRegistrySelection();
            return registryState.owned
                ? [...(registryState.selection?.model.config.optionSpecs.reasoningLevel.values ?? [])]
                : [];
        },
        generateWorkspaceText: async (input, options) => {
            const selection = normalizeModelSelection(deps.providerRegistry.getView(), input.selection) ??
                input.selection;
            return await deps.runtime.generateWorkspaceText({ ...input, selection }, { abortSignal: options?.abortSignal, traceContext: options?.traceContext ?? deps.traceContext, });
        },
        testModelConnectivity: async (input, options) => {
            const temporary = input.mode === "temporary";
            if (temporary && !deps.temporaryModelFactory) {
                throw new Error("\u5F53\u524D Environment \u672A\u63D0\u4F9B\u4E34\u65F6 Model \u89E3\u6790\u80FD\u529B");
            }
            const selection = temporary
                ? input.selection
                : completeAuxiliaryRegistryModelSelection(deps.providerRegistry, input.selection);
            await deps.runtime.testModelConnectivity({ selection }, {
                abortSignal: options?.abortSignal,
                traceContext: options?.traceContext ?? deps.traceContext,
                ...(temporary ? { rawModelFactory: deps.temporaryModelFactory } : {}),
            });
        },
        setModel: async (modelId, options) => {
            const registrySelection = typeof modelId === "string"
                ? resolveRegistryOwnedSelection(deps.providerRegistry, modelId, deps.configuredDefaultModelSelection)
                : resolveRegistryOwnedModelSelection(deps.providerRegistry, modelId);
            if (!registrySelection) {
                throw new Error(`Provider Registry 中不存在 Model: ${modelId}`);
            }
            const previousSelection = deps.runtime.getSessionModelSelection();
            const previousModel = formatLegacyRuntimeModelValue(previousSelection);
            const model = formatLegacyRuntimeModelValue(registrySelection.selection);
            const sessionSelection: ModelSelection = {
                providerId: registrySelection.selection.providerId,
                modelId: registrySelection.selection.modelId,
                ...(registrySelection.selection.options
                    ? { options: { ...registrySelection.selection.options } }
                    : {}),
            };
            deps.runtime.setSessionModelSelection(sessionSelection);
            if (!options?.transient) {
                deps.runtime.recordPendingModelChange({
                    fromModel: previousSelection,
                    fromModelLabel: previousModel,
                    toModel: sessionSelection,
                    toModelLabel: model,
                });
                await persistSessionModelSelection(deps);
            }
            deps.logger.info("Session model updated", {
                ...traceContextToLogContext(deps.traceContext),
                event: "session.model.updated",
                model,
                module: "bootstrap",
                previousModel,
                status: "completed",
            });
            return { model, previousModel, traceId: deps.traceContext.traceId, };
        },
        setThoughtLevel: async (level) => {
            const registryState = currentRegistrySelection();
            if (registryState.owned) {
                const currentSelection = deps.runtime.getSessionModelSelection();
                if (!currentSelection)
                    throw new Error("Select a model before choosing reasoning effort");
                const registrySelection = registryState.selection ??
                    resolveRegistryOwnedModelSelection(registryState.registry, { providerId: currentSelection.providerId, modelId: currentSelection.modelId, })!;
                const previousThoughtLevel = resolveRegistryThoughtLevel(registrySelection, currentSelection.options?.reasoningLevel);
                const thoughtLevel = requireRegistryThoughtLevel(registrySelection, level);
                deps.runtime.setSessionModelSelection({
                    ...currentSelection,
                    options: { ...currentSelection.options, reasoningLevel: thoughtLevel, },
                });
                await persistSessionModelSelection(deps);
                deps.logger.info("Session reasoning effort updated", {
                    ...traceContextToLogContext(deps.traceContext),
                    event: "session.reasoning_effort.updated",
                    module: "bootstrap",
                    previousThoughtLevel,
                    status: "completed",
                    thoughtLevel,
                });
                return { previousThoughtLevel, thoughtLevel, traceId: deps.traceContext.traceId, };
            }
            throw new Error("\u5F53\u524D Session Model \u4E0D\u5C5E\u4E8E Provider Registry");
        },
    };
}
async function persistSessionModelSelection(deps: SessionModelDeps): Promise<void> {
    if (!deps.sessionStore.saveSessionEntry)
        return;
    const selection = deps.runtime.getSessionModelSelection();
    if (!selection)
        return;
    const timestamp = Date.now();
    try {
        await deps.sessionStore.saveSessionEntry({
            id: `${deps.sessionId}:runtime-model-selection`,
            sessionID: deps.sessionId,
            type: SESSION_ENTRY_MODEL_SELECTION,
            touchSession: false,
            time: { created: timestamp, updated: timestamp },
            data: {
                modelId: selection.modelId,
                providerId: selection.providerId,
                ...(selection.options ? { options: selection.options } : {}),
            },
        });
    }
    catch (error) {
        deps.logger.warn("Session model selection persistence failed", {
            ...traceContextToLogContext(deps.traceContext),
            error: error instanceof Error ? error.message : String(error),
            event: "session.model_selection.persist_failed",
            modelId: selection.modelId,
            module: "bootstrap",
            providerId: selection.providerId,
            status: "failed",
            thoughtLevel: selection.options?.reasoningLevel,
        });
    }
}
function formatLegacyRuntimeModelValue(selection: ModelSelection | undefined): string {
    return selection ? `${selection.providerId}/${selection.modelId}` : "";
}
