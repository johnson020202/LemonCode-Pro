import { applyComposerPermissionGrant } from "@/v4/composer/composerPermissionGrant.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LCODE_AGENT_PROVIDER, resolveExecutionState } from "@lcode/shared";
import { applyComposerPlanTransition } from "@/v4/composer/composerPlanTransition.js";
import type { LCodeConfigOption, ModelSelection, LCodeProvider, LCodeSlashCommand } from "@lcode/shared";
import type { SessionConfigState } from "@lcode/shared/lcode-protocol-v4";
import type { IModelSelectionService } from "@lcode/services";
import type { ModelSelectionView } from "@lcode/services";
import { completeNewModelSelection } from "@lcode/provider";
import { useModelSelectionServiceView, type ModelSelectionRead } from "@/hooks/useModelSelectionView.js";
import { submissionModeSchema } from "@lcode/shared/lcode-protocol-v4";
import { prepareWorkspaceWithLCodeSessionService } from "@/hooks/useWorkspacePrepare.js";
import { useLCodeSessionService } from "@/hooks/useLCodeSessionService.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { parseModelPickerValue } from "@/lib/lcodeSessionProjection.js";
import { initializeNewTaskDraft, refreshUneditedNewTaskDefaults } from "@/v4/composer/newTaskDraft.js";
import { clearV4ComposerDraft, persistV4ComposerDraft, readV4ComposerDraft, V4_DRAFT_SCOPE_ROOT, type V4ComposerDraft } from "@/v4/composer/composerDraftStore.js";
import { resolveAppFollowupMode } from "@/v4/composer/followupModeSettings.js";
import { logger } from "@/logger.js";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { updateDraftModelSelectionOption } from "@/v4/composer/draftModelSelection.js";
import { V4_PRIMARY_PANE_ID } from "@/v4/paneLayoutTree.js";
const workspaceCatalogHydrationFlights = new Map<string, Promise<void>>();
function applyDraftModelSelection(current: Partial<SessionConfigState>, model: ModelSelection): Partial<SessionConfigState> {
    const next = {
        ...current,
        modelSelection: {
            providerId: model.providerId,
            modelId: model.modelId,
            ...(model.options ? { options: { ...model.options } } : {}),
        },
        provider: model.providerId,
        model: model.modelId,
    };
    delete next.thought;
    return next;
}
function shouldHydrateWorkspaceCatalog(params: { configOptions: readonly LCodeConfigOption[]; sessionId: string | null; slashCommands: readonly LCodeSlashCommand[]; }): boolean {
    const hasModePresentation = params.configOptions.some((option) => option.category === "mode" && option.type === "select");
    return params.slashCommands.length === 0 || !hasModePresentation;
}
interface DraftConfigControl {
    modelSelectionRead: ModelSelectionRead;
    modelCatalogView: ModelSelectionView | null;
    draftConfig: Partial<SessionConfigState>;
    draftConfigRef: React.RefObject<Partial<SessionConfigState>>;
    resolveInitialDraftConfig: () => Partial<SessionConfigState> | undefined;
    composerDraft: V4ComposerDraft;
    updateComposerContent: (content: Pick<V4ComposerDraft, "text" | "editorStateJson" | "mention">) => void;
    replaceComposerDraft: (draft: Omit<V4ComposerDraft, "updatedAt">) => void;
    promoteComposerDraft: (createdSessionId: string) => void;
    captureAcceptedModelSelection: (selection: ModelSelection, expectedSelection?: ModelSelection) => () => void;
    handleDraftSelectModel: (modelProvider: string, model: string) => ModelSelection;
    handleDraftSelectThought: (thought: string, modelContext: { provider: string; model: string; }) => ModelSelection | null;
    handleDraftSelectSpeed: (speed: string, modelContext: { provider: string; model: string; }) => ModelSelection | null;
    handleDraftSwitchMode: (mode: string) => void;
}
export function useDraftConfigControl(params: {
    paneId?: string;
    workspacePath: string;
    workspaceIdentity?: string;
    provider?: LCodeProvider;
    sessionId: string | null;
    sessionConfig?: Partial<SessionConfigState> | null;
    agentStartupAllowed?: boolean;
    modelSelectionService: IModelSelectionService | null;
}): DraftConfigControl {
    const { paneId, workspacePath, workspaceIdentity, provider, sessionId, sessionConfig, agentStartupAllowed = true, modelSelectionService, } = params;
    const workspaceKey = workspaceIdentity?.trim() || workspacePath;
    const displayProvider = provider ?? LCODE_AGENT_PROVIDER;
    const lcodeSessionService = useLCodeSessionService(workspacePath, null, workspaceIdentity);
    const { settings: sharedSettings } = useSettings();
    const appFollowupMode = resolveAppFollowupMode(sharedSettings);
    // Isolate unsent draft text & model selection per split pane so parallel dialogs
    // can independently pick the same model or different models without clobbering each other.
    const draftRootScopeId = paneId && paneId !== V4_PRIMARY_PANE_ID
        ? `${V4_DRAFT_SCOPE_ROOT}:${paneId}`
        : V4_DRAFT_SCOPE_ROOT;
    const scopeId = sessionId ?? draftRootScopeId;
    const scopeKey = JSON.stringify([workspaceKey, scopeId]);
    const loadedScope = useMemo(() => ({
        scopeKey,
        draft: readV4ComposerDraft(workspacePath, workspaceIdentity, scopeId) ?? { text: "", updatedAt: 0, },
    }), [scopeKey]);
    const [storedState, setStoredState] = useState(loadedScope);
    let currentState = storedState.scopeKey === scopeKey ? storedState : loadedScope;
    let draft = currentState.draft;
    const modelCatalogRead = useModelSelectionServiceView(modelSelectionService);
    const modelCatalogView = modelCatalogRead.state.status === "ready" ? modelCatalogRead.state.view : null;
    const requestedSelection = draft.modelSelection ?? null;
    const modelSelectionRead = useModelSelectionServiceView(modelSelectionService, true, "remote-waiting", { selection: requestedSelection, });
    const modelSelectionView = modelSelectionRead.state.status === "ready" ? modelSelectionRead.state.view : null;
    const initializeAsNewTask = sessionId === null || draft.initializeFromNewTask === true;
    if (!draft.mode && (initializeAsNewTask ? modelCatalogView !== null : sessionConfig != null)) {
        const mode = submissionModeSchema.safeParse(sessionConfig?.mode);
        draft =
            initializeAsNewTask && modelCatalogView
                ? initializeNewTaskDraft(draft, workspacePath, workspaceIdentity, modelCatalogView)
                : {
                    ...draft,
                    mode: mode.success && mode.data !== "plan" ? mode.data : "build",
                    planEnabled: resolveExecutionState(sessionConfig ?? {}).planEnabled,
                    modelSelection: sessionConfig?.modelSelection,
                };
    }
    if (sessionId === null && draft.mode && modelCatalogView) {
        draft = refreshUneditedNewTaskDefaults(draft, modelCatalogView);
    }
    if (sessionConfig) {
        draft = applyComposerPlanTransition(draft, sessionConfig.planTransition);
        draft = applyComposerPermissionGrant(draft, sessionConfig.permissionGrant);
    }
    if (draft !== currentState.draft)
        currentState = { ...currentState, draft };
    if (currentState !== storedState)
        setStoredState(currentState);
    const stateRef = useRef(currentState);
    stateRef.current = currentState;
    const effectiveSelection = modelSelectionView && draft.modelSelection === requestedSelection
        ? (modelSelectionView.effectiveSelection ?? undefined)
        : draft.modelSelection;
    const draftConfig = useMemo<Partial<SessionConfigState>>(() => ({
        mode: draft.mode,
        planEnabled: draft.planEnabled ?? false,
        modelSelection: effectiveSelection,
        provider: effectiveSelection?.providerId ?? "",
        model: effectiveSelection?.modelId ?? "",
        thought: effectiveSelection?.options?.reasoningLevel ?? "",
    }), [draft.mode, draft.planEnabled, effectiveSelection]);
    const draftConfigRef = useRef(draftConfig);
    draftConfigRef.current = draftConfig;
    const lastPersistedDraftRef = useRef<V4ComposerDraft | null>(null);
    useEffect(() => {
        if ((draft.mode || draft.initializeFromNewTask) &&
            draft !== lastPersistedDraftRef.current &&
            stateRef.current.draft === draft &&
            stateRef.current.scopeKey === scopeKey) {
            persistV4ComposerDraft(workspacePath, workspaceIdentity, scopeId, draft);
            lastPersistedDraftRef.current = draft;
        }
    }, [draft, scopeKey]);
    const updateComposerDraft = useCallback((update: (current: V4ComposerDraft) => V4ComposerDraft) => {
        if (stateRef.current.scopeKey !== scopeKey)
            return;
        const previous = stateRef.current.draft;
        const next = update(previous);
        const nextState = { ...stateRef.current, draft: next };
        stateRef.current = nextState;
        const selection = next.modelSelection === previous.modelSelection
            ? draftConfigRef.current.modelSelection
            : next.modelSelection;
        draftConfigRef.current = {
            mode: next.mode,
            planEnabled: next.planEnabled ?? false,
            modelSelection: selection,
            provider: selection?.providerId ?? "",
            model: selection?.modelId ?? "",
            thought: selection?.options?.reasoningLevel ?? "",
        };
        setStoredState(nextState);
        persistV4ComposerDraft(workspacePath, workspaceIdentity, scopeId, next);
        lastPersistedDraftRef.current = next;
    }, [scopeKey, workspacePath, workspaceIdentity, scopeId]);
    const updateDraftConfig = useCallback((update: (current: Partial<SessionConfigState>) => Partial<SessionConfigState>) => {
        const next = update(draftConfigRef.current);
        const mode = submissionModeSchema.safeParse(next.mode);
        updateComposerDraft((current) => ({
            ...current,
            mode: mode.success ? mode.data : current.mode,
            modelSelection: next.modelSelection,
            modelSelectionEdited: true,
            ...(current.initializeFromNewTask
                ? { mode: mode.success ? mode.data : "build", initializeFromNewTask: undefined }
                : {}),
        }));
    }, [updateComposerDraft]);
    const captureAcceptedModelSelection = useCallback((selection: ModelSelection, expectedSelection: ModelSelection = selection): (() => void) => {
        const original = stateRef.current.draft.modelSelection;
        const effective = draftConfigRef.current.modelSelection;
        if (effective?.providerId !== expectedSelection.providerId ||
            effective.modelId !== expectedSelection.modelId ||
            effective.options?.reasoningLevel !== expectedSelection.options?.reasoningLevel ||
            effective.options?.speed !== expectedSelection.options?.speed)
            return () => { };
        return () => {
            if (stateRef.current.scopeKey !== scopeKey ||
                stateRef.current.draft.modelSelection !== original)
                return;
            updateComposerDraft((current) => ({ ...current, modelSelection: selection }));
        };
    }, [scopeKey, updateComposerDraft]);
    const resolveInitialDraftConfig = useCallback((): Partial<SessionConfigState> | undefined => {
        if (!draftConfigRef.current.mode)
            return undefined;
        const config = { ...draftConfigRef.current };
        if (appFollowupMode) {
            config.followupMode = appFollowupMode;
        }
        return config;
    }, [appFollowupMode]);
    const updateComposerContent = useCallback((content: Pick<V4ComposerDraft, "text" | "editorStateJson" | "mention">) => {
        updateComposerDraft((current) => ({ ...current, editorStateJson: undefined, mention: undefined, ...content, }));
    }, [updateComposerDraft]);
    const replaceComposerDraft = useCallback((replacement: Omit<V4ComposerDraft, "updatedAt">) => {
        updateComposerDraft((current) => ({ ...replacement, lastPermissionGrantId: current.lastPermissionGrantId, updatedAt: Date.now(), }));
    }, [updateComposerDraft]);
    const promoteComposerDraft = useCallback((createdSessionId: string) => {
        if (stateRef.current.scopeKey !== scopeKey || scopeId !== draftRootScopeId)
            return;
        const targetSessionId = createdSessionId.trim();
        if (!targetSessionId)
            return;
        const written = persistV4ComposerDraft(workspacePath, workspaceIdentity, targetSessionId, stateRef.current.draft);
        if (!written)
            return;
        clearV4ComposerDraft(workspacePath, workspaceIdentity, draftRootScopeId);
    }, [draftRootScopeId, scopeId, scopeKey, workspaceIdentity, workspacePath]);
    useEffect(() => {
        const isDraft = sessionId === null;
        const store = useLCodeSessionStore.getState();
        const workspaceState = store.getWorkspaceState(workspacePath, workspaceIdentity);
        if (!agentStartupAllowed) {
            store.setConfigOptionsStatus(workspacePath, "idle", workspaceIdentity);
            return;
        }
        const configOptions = workspaceState.configOptions ?? [];
        const hasModePresentation = configOptions.some((option) => option.category === "mode" && option.type === "select");
        const hasSlashCommandCatalog = workspaceState.slashCommands.length > 0;
        const shouldHydrateCatalog = shouldHydrateWorkspaceCatalog({ configOptions, sessionId, slashCommands: workspaceState.slashCommands, });
        logger.debug("[v4-workspace-catalog] hydration check", {
            catalogScope: isDraft ? "draft" : "known-session",
            hasModePresentation,
            hasSlashCommandCatalog,
            flightInProgress: workspaceCatalogHydrationFlights.has(workspaceKey),
            configOptionsStatus: workspaceState.configOptionsStatus,
            workspaceKey,
        });
        const existingFlight = workspaceCatalogHydrationFlights.get(workspaceKey);
        if (existingFlight) {
            return;
        }
        if (!shouldHydrateCatalog) {
            return;
        }
        store.setConfigOptionsStatus(workspacePath, "loading", workspaceIdentity);
        const flight = prepareWorkspaceWithLCodeSessionService({ workspacePath, workspaceIdentity, provider: displayProvider, lcodeSessionService, })
            .then((prepareResult) => {
            const baseOptions = prepareResult.configOptions ?? [];
            logger.debug("[v4-workspace-catalog] hydration done", {
                catalogScope: isDraft ? "draft" : "known-session",
                optionCount: baseOptions.length,
                slashCommandCount: prepareResult.slashCommands?.length ?? 0,
                modeCurrentValue: String(baseOptions.find((option) => option.category === "mode" && option.type === "select")
                    ?.currentValue ?? ""),
                workspaceKey,
            });
            const latest = useLCodeSessionStore.getState();
            latest.setConfigOptions(workspacePath, baseOptions, workspaceIdentity);
            latest.setConfigOptionsStatus(workspacePath, "ready", workspaceIdentity);
            latest.setSlashCommands(workspacePath, prepareResult.slashCommands ?? [], workspaceIdentity);
        })
            .catch((error) => {
            useLCodeSessionStore
                .getState()
                .setConfigOptionsStatus(workspacePath, "error", workspaceIdentity);
            logger.warn(`[v4-workspace-catalog] workspace 目录水合失败: ${String(error)}`);
        })
            .finally(() => {
            workspaceCatalogHydrationFlights.delete(workspaceKey);
        });
        workspaceCatalogHydrationFlights.set(workspaceKey, flight);
    }, [
        agentStartupAllowed,
        displayProvider,
        sessionId,
        workspaceIdentity,
        workspaceKey,
        workspacePath,
        lcodeSessionService,
    ]);
    const handleDraftSelectModel = useCallback((modelProvider: string, model: string) => {
        const modelId = modelProvider ? `${modelProvider}/${model}` : model;
        const parsedSelection = parseModelPickerValue(modelId);
        const modelSelection = modelCatalogView
            ? (completeNewModelSelection(modelCatalogView, parsedSelection, { speed: "highest" }) ??
                parsedSelection)
            : parsedSelection;
        logger.debug("[v4-draft-config] select model", {
            modelProvider,
            model,
            modelId,
            modelSelectionProviderId: modelSelection.providerId,
            modelSelectionModelId: modelSelection.modelId,
            workspacePath,
            workspaceIdentity: workspaceIdentity ?? null,
        });
        updateDraftConfig((current) => applyDraftModelSelection(current, modelSelection));
        return modelSelection;
    }, [modelCatalogView, updateDraftConfig, workspaceIdentity, workspacePath]);
    const handleDraftSelectThought = useCallback((thought: string, modelContext: { provider: string; model: string; }) => {
        const modelSelection = updateDraftModelSelectionOption(draftConfigRef.current, modelContext, "reasoningLevel", thought);
        if (!modelSelection)
            return null;
        updateDraftConfig((current) => ({
            ...current,
            modelSelection,
            provider: modelSelection.providerId,
            model: modelSelection.modelId,
            thought: modelSelection.options?.reasoningLevel ?? "",
        }));
        return modelSelection;
    }, [updateDraftConfig]);
    const handleDraftSelectSpeed = useCallback((speed: string, modelContext: { provider: string; model: string; }) => {
        const modelSelection = updateDraftModelSelectionOption(draftConfigRef.current, modelContext, "speed", speed);
        if (!modelSelection)
            return null;
        updateDraftConfig((current) => ({ ...current, modelSelection, provider: modelSelection.providerId, model: modelSelection.modelId, }));
        return modelSelection;
    }, [updateDraftConfig]);
    const handleDraftSwitchMode = useCallback((mode: string) => {
        if (mode === "plan" || mode === "plan-off") {
            updateComposerDraft((current) => ({
                ...current,
                mode: current.mode === "plan" ? "build" : (current.mode ?? "build"),
                planEnabled: mode === "plan",
                initializeFromNewTask: undefined,
            }));
            return;
        }
        const parsed = submissionModeSchema.safeParse(mode);
        if (parsed.success)
            updateComposerDraft((current) => ({ ...current, mode: parsed.data, initializeFromNewTask: undefined, }));
    }, [updateComposerDraft]);
    return {
        modelSelectionRead,
        modelCatalogView,
        draftConfig,
        draftConfigRef,
        resolveInitialDraftConfig,
        composerDraft: draft,
        updateComposerContent,
        replaceComposerDraft,
        promoteComposerDraft,
        captureAcceptedModelSelection,
        handleDraftSelectModel,
        handleDraftSelectThought,
        handleDraftSelectSpeed,
        handleDraftSwitchMode,
    };
}
export function buildDraftCreateConfigPayload(draftConfig: Partial<SessionConfigState>, appFollowupMode?: SessionConfigState["followupMode"] | null): { config?: Partial<SessionConfigState>; } {
    const config: Partial<SessionConfigState> = { ...draftConfig };
    if (appFollowupMode) {
        config.followupMode = appFollowupMode;
    }
    return Object.keys(config).length > 0 ? { config } : {};
}
