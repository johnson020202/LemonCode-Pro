import type { SessionCreateSource } from "@lcode/shared";
import { buildNativeSupplierKey, normalizeAgentProviderToLCodeAgent, type LCodeConfigOption, type ModelSelectionResolution, type LCodeProvider, type LCodeSlashCommand, type LCodeTaskMeta, type LCodeTaskRuntimeStatus, type LCodeWorkspaceInitStatus } from "@lcode/shared";
import { areConfigOptionsEquivalent } from "@/lib/configOptionsEquality.js";
import type { LCodeUiError } from "@/lib/lcodeUiError.js";
import { pushNavEntry } from "@/lib/taskNavigationHistory.js";
import { useCommitReviewNavigationStore } from "./commitReviewNavigationStore.js";
import { resolveTaskRestorePreloadConfigOptions } from "@/lib/taskModelRecovery.js";
import type { LCodeSessionStoreState, ConfigOptionsStatus, ComposerMentionPrefill, GroupedDraftTaskState, GroupedDraftTaskPlacement, ModelSwitchStage, WorkspaceLCodeUIState } from "@/store/lcodeSessionStoreTypes.js";
import { getTaskMeta, getWorkspaceState, getWorkspaceInitState, updateWorkspaceState } from "@/store/lcodeSessionStoreSelectors.js";
type SetFn = (partial: LCodeSessionStoreState | Partial<LCodeSessionStoreState> | ((state: LCodeSessionStoreState) => LCodeSessionStoreState | Partial<LCodeSessionStoreState>)) => void;
let groupedDraftSequence = 0;
let lastManualDraftTimestamp = 0;
export function getLastManualDraftTimestamp(): number {
    return lastManualDraftTimestamp;
}
function createGroupedDraftId(createdAt: number): string {
    groupedDraftSequence += 1;
    return `grouped-draft-${createdAt}-${groupedDraftSequence}`;
}
function normalizeThoughtLevelConfigOption(option: LCodeConfigOption): LCodeConfigOption {
    if (option.type !== "select" ||
        (option.id !== "thought_level" && option.category !== "thought_level")) {
        return option;
    }
    const currentValue = typeof option.currentValue === "string" ? option.currentValue : "";
    if (option.options?.some((entry) => entry.value === currentValue)) {
        return option;
    }
    const fallbackValue = option.options?.[0]?.value;
    if (!fallbackValue) {
        return option;
    }
    return { ...option, currentValue: fallbackValue };
}
function normalizeConfigOptions(options: LCodeConfigOption[]): LCodeConfigOption[] {
    return options.map(normalizeThoughtLevelConfigOption);
}
function cloneConfigOptions(options: readonly LCodeConfigOption[]): LCodeConfigOption[] {
    return options.map((option) => ({ ...option, options: option.options?.map((entry) => ({ ...entry })), }));
}
function isSameGroupedDraftPlacement(left: GroupedDraftTaskPlacement, right: GroupedDraftTaskPlacement): boolean {
    if (left.type !== right.type) {
        return false;
    }
    if (left.type === "top") {
        return true;
    }
    return right.type === "group" && left.groupId === right.groupId;
}
function isModeConfigOption(option: LCodeConfigOption): boolean {
    return option.category === "mode" && option.type === "select";
}
function createFallbackModeOption(params: { currentModeId: string; options?: NonNullable<LCodeConfigOption["options"]>; }): LCodeConfigOption {
    const options = params.options?.length
        ? params.options
        : [{ value: params.currentModeId, name: params.currentModeId }];
    return { id: "mode", name: "Mode", category: "mode", type: "select", currentValue: params.currentModeId, options, };
}
function replaceModeConfigOption(currentOptions: LCodeConfigOption[] | null, nextModeOption: LCodeConfigOption | null): LCodeConfigOption[] | null {
    const options = currentOptions ?? [];
    const modeIndex = options.findIndex(isModeConfigOption);
    if (modeIndex === -1) {
        if (!nextModeOption) {
            return currentOptions;
        }
        return normalizeConfigOptions([...options, nextModeOption]);
    }
    if (!nextModeOption) {
        return normalizeConfigOptions([ ...options.slice(0, modeIndex), ...options.slice(modeIndex + 1), ]);
    }
    return normalizeConfigOptions([ ...options.slice(0, modeIndex), nextModeOption, ...options.slice(modeIndex + 1), ]);
}
function updateCurrentModeConfigOption(currentOptions: LCodeConfigOption[] | null, modeId: string | null): LCodeConfigOption[] | null {
    const options = currentOptions ?? [];
    const existingModeOption = options.find(isModeConfigOption);
    if (!modeId) {
        if (!existingModeOption) {
            return currentOptions;
        }
        if ((existingModeOption.options?.length ?? 0) === 0) {
            return replaceModeConfigOption(currentOptions, null);
        }
        return replaceModeConfigOption(currentOptions, { ...existingModeOption, currentValue: "", });
    }
    if (!existingModeOption) {
        return replaceModeConfigOption(currentOptions, createFallbackModeOption({ currentModeId: modeId }));
    }
    return replaceModeConfigOption(currentOptions, { ...existingModeOption, currentValue: modeId, });
}
function updateActiveTaskConfigOptions(current: WorkspaceLCodeUIState, updater: (options: LCodeConfigOption[] | null) => LCodeConfigOption[] | null): Pick<WorkspaceLCodeUIState, "taskConfigOptionsByTaskId"> | null {
    const activeTaskId = current.activeTaskId;
    if (!activeTaskId) {
        return null;
    }
    const currentTaskOptions = current.taskConfigOptionsByTaskId[activeTaskId];
    if (!currentTaskOptions) {
        return null;
    }
    const nextTaskOptions = updater(currentTaskOptions);
    if (nextTaskOptions === currentTaskOptions || !nextTaskOptions) {
        return null;
    }
    return { taskConfigOptionsByTaskId: { ...current.taskConfigOptionsByTaskId, [activeTaskId]: nextTaskOptions, }, };
}
function resolveActiveTaskConfigOptionsOnSwitch(current: WorkspaceLCodeUIState, taskId: string): { configOptions: LCodeConfigOption[]; status: ConfigOptionsStatus; } | null {
    const cachedTaskConfigOptions = current.taskConfigOptionsByTaskId[taskId];
    if (cachedTaskConfigOptions) {
        return { configOptions: cachedTaskConfigOptions, status: current.taskConfigOptionsStatusByTaskId[taskId] ?? "ready", };
    }
    const taskMeta = getTaskMeta(current, taskId);
    const preloadedOptions = normalizeConfigOptions(resolveTaskRestorePreloadConfigOptions({
        taskMeta: {
            provider: taskMeta?.provider ?? current.selectedProvider,
            model: taskMeta?.model,
            mode: taskMeta?.mode,
            thoughtLevel: taskMeta?.thoughtLevel,
        },
    }));
    if (preloadedOptions.length === 0) {
        return null;
    }
    return { configOptions: preloadedOptions, status: "loading", };
}
export function createWorkspaceSlice(set: SetFn) {
    return {
        setActiveTaskId: (workspacePath: string, id: string | null, workspaceIdentity?: string) => {
            useCommitReviewNavigationStore.getState().cancel();
            set((state) => {
                const workspaceUpdate = updateWorkspaceState(state, workspacePath, (current) => {
                    const { [id ?? ""]: _ignoredUnreadTask, ...restTaskUnreadByTaskId } = current.taskUnreadByTaskId;
                    const optimisticTask = id ? current.optimisticTaskListByTaskId[id] : undefined;
                    const nextOptimisticTaskListByTaskId = id && typeof optimisticTask?.unreadAt === "number"
                        ? {
                            ...current.optimisticTaskListByTaskId,
                            [id]: { ...optimisticTask, unreadAt: undefined, },
                        }
                        : current.optimisticTaskListByTaskId;
                    const activeTaskId = id;
                    const activeTaskConfig = activeTaskId
                        ? resolveActiveTaskConfigOptionsOnSwitch(current, activeTaskId)
                        : null;
                    const nextState = {
                        ...current,
                        taskUnreadByTaskId: restTaskUnreadByTaskId,
                        optimisticTaskListByTaskId: nextOptimisticTaskListByTaskId,
                        activeTaskId: id,
                        groupedDraftTask: id ? null : current.groupedDraftTask,
                    };
                    return activeTaskId && activeTaskConfig
                        ? {
                            ...nextState,
                            taskConfigOptionsByTaskId: {
                                ...current.taskConfigOptionsByTaskId,
                                [activeTaskId]: activeTaskConfig.configOptions,
                            },
                            taskConfigOptionsStatusByTaskId: {
                                ...current.taskConfigOptionsStatusByTaskId,
                                [activeTaskId]: activeTaskConfig.status,
                            },
                        }
                        : nextState;
                }, workspaceIdentity);
                const navUpdate = id
                    ? { taskNavHistory: pushNavEntry(state.taskNavHistory, workspacePath, id, workspaceIdentity), }
                    : {};
                return { ...workspaceUpdate, ...navUpdate };
            });
        },
        promoteGroupedDraftTask: (workspacePath: string, taskId: string, draft: GroupedDraftTaskState, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                const optimisticTask: LCodeTaskMeta = {
                    taskId,
                    traceId: `session-${taskId}` as LCodeTaskMeta["traceId"],
                    title: "",
                    workspacePath,
                    ...(workspaceIdentity ? { workspaceIdentity } : {}),
                    createdAt: draft.createdAt,
                    updatedAt: 0,
                    mode: "build",
                    provider: current.selectedProvider,
                };
                return {
                    ...current,
                    groupedDraftTask: current.groupedDraftTask?.draftId === draft.draftId
                        ? null
                        : current.groupedDraftTask,
                    optimisticTaskListByTaskId: {
                        ...current.optimisticTaskListByTaskId,
                        [taskId]: current.optimisticTaskListByTaskId[taskId] ?? optimisticTask,
                    },
                    promotedGroupedDraftTaskByTaskId: { ...current.promotedGroupedDraftTaskByTaskId, [taskId]: draft, },
                };
            }, workspaceIdentity));
        },
        clearPromotedGroupedDraftTask: (workspacePath: string, taskId: string, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                if (!current.promotedGroupedDraftTaskByTaskId[taskId]) {
                    return current;
                }
                const { [taskId]: _consumedPromotedDraft, ...restPromotedGroupedDraftTaskByTaskId } = current.promotedGroupedDraftTaskByTaskId;
                return { ...current, promotedGroupedDraftTaskByTaskId: restPromotedGroupedDraftTaskByTaskId, };
            }, workspaceIdentity));
        },
        setDraftSessionId: (workspacePath: string, sessionId: string | null, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                if (current.draftSessionId === sessionId) {
                    return current;
                }
                return { ...current, draftSessionId: sessionId };
            }, workspaceIdentity));
        },
        invalidateDraftRuntime: (workspacePath: string, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({
                ...current,
                draftRuntimeInvalidationVersion: current.draftRuntimeInvalidationVersion + 1,
                draftSessionId: null,
            }), workspaceIdentity));
        },
        requestComposerTextInsert: (workspacePath: string, text: string, workspaceIdentity?: string, mention?: ComposerMentionPrefill, mode?: "replace" | "prepend-if-missing") => {
            let nextRequestId = 0;
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                const requestId = current.composerTextInsertVersion + 1;
                nextRequestId = requestId;
                return {
                    ...current,
                    composerTextInsertVersion: requestId,
                    composerTextInsertRequest: {
                        requestId,
                        text,
                        ...(mention ? { mention } : {}),
                        ...(mode ? { mode } : {}),
                    },
                };
            }, workspaceIdentity));
            return nextRequestId;
        },
        clearComposerTextInsertRequest: (workspacePath: string, requestId: number, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => current.composerTextInsertRequest?.requestId === requestId
                ? { ...current, composerTextInsertRequest: null }
                : current, workspaceIdentity));
        },
        requestTimelineBottom: (workspacePath: string, taskId: string, workspaceIdentity?: string) => {
            let nextRequestId = 0;
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                const requestId = current.timelineBottomRequestVersion + 1;
                nextRequestId = requestId;
                return {
                    ...current,
                    timelineBottomRequestVersion: requestId,
                    timelineBottomRequest: { requestId, taskId },
                };
            }, workspaceIdentity));
            return nextRequestId;
        },
        clearTimelineBottomRequest: (workspacePath: string, requestId: number, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => current.timelineBottomRequest?.requestId === requestId
                ? { ...current, timelineBottomRequest: null }
                : current, workspaceIdentity));
        },
        startDraft: (workspacePath: string, provider?: LCodeProvider, workspaceIdentity?: string, options?: { groupedDraftPlacement?: GroupedDraftTaskPlacement; createSource?: SessionCreateSource; resetDraft?: boolean; }) => {
            lastManualDraftTimestamp = Date.now();
            const normalizedProvider = provider
                ? normalizeAgentProviderToLCodeAgent(provider)
                : undefined;
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                const nextSelectedProvider = normalizeAgentProviderToLCodeAgent(normalizedProvider ?? current.selectedProvider);
                const shouldResetSupplierForDraftProvider = Boolean(normalizedProvider) && nextSelectedProvider !== current.selectedProvider;
                const shouldClearSlashCommands = current.activeTaskId !== null || shouldResetSupplierForDraftProvider;
                const shouldInheritActiveTaskConfig = current.activeTaskId !== null && !shouldResetSupplierForDraftProvider;
                const activeTaskIdForInheritance = shouldInheritActiveTaskConfig
                    ? current.activeTaskId
                    : null;
                const cachedActiveTaskConfigOptions = activeTaskIdForInheritance
                    ? current.taskConfigOptionsByTaskId[activeTaskIdForInheritance]
                    : null;
                const inheritedConfigOptions = activeTaskIdForInheritance
                    ? cachedActiveTaskConfigOptions && cachedActiveTaskConfigOptions.length > 0
                        ? cachedActiveTaskConfigOptions
                        :
                            current.configOptions
                    : null;
                const inheritedDraftConfigOptions = inheritedConfigOptions && inheritedConfigOptions.length > 0
                    ? cloneConfigOptions(inheritedConfigOptions)
                    : null;
                const inheritedConfigOptionsStatus = current.activeTaskId && inheritedDraftConfigOptions
                    ? (current.taskConfigOptionsStatusByTaskId[current.activeTaskId] ?? "ready")
                    : current.configOptionsStatus;
                const nextGroupedDraftTask = (() => {
                    const placement = options?.groupedDraftPlacement;
                    if (!placement) {
                        return null;
                    }
                    if (current.activeTaskId === null &&
                        current.groupedDraftTask &&
                        isSameGroupedDraftPlacement(current.groupedDraftTask.placement, placement)) {
                        return current.groupedDraftTask;
                    }
                    if (current.activeTaskId === null && current.groupedDraftTask) {
                        return {
                            ...current.groupedDraftTask,
                            workspacePath,
                            ...(workspaceIdentity ? { workspaceIdentity } : {}),
                            placement,
                        };
                    }
                    const createdAt = Date.now();
                    return {
                        draftId: createGroupedDraftId(createdAt),
                        workspacePath,
                        ...(workspaceIdentity ? { workspaceIdentity } : {}),
                        placement,
                        createdAt,
                    };
                })();
                return {
                    ...current,
                    activeTaskId: null,
                    groupedDraftTask: nextGroupedDraftTask,
                    draftCreateSource: options?.createSource ?? (options?.groupedDraftPlacement ? "group" : "session"),
                    draftRuntime: { status: "idle", error: null },
                    ...(inheritedDraftConfigOptions
                        ? {
                            configOptions: inheritedDraftConfigOptions,
                            configOptionsStatus: inheritedConfigOptionsStatus,
                            draftSessionId: null,
                        }
                        : {}),
                    draftError: null,
                    modelSwitchRequestId: null,
                    modelSwitchPending: false,
                    modelSwitchStage: "idle",
                    draftFocusVersion: current.draftFocusVersion + 1,
                    draftResetVersion: (current.draftResetVersion ?? 0) + (options?.resetDraft ? 1 : 0),
                    optimisticMessages: [],
                    ...(shouldClearSlashCommands ? { slashCommands: [] } : {}),
                    ...(normalizedProvider ? { selectedProvider: nextSelectedProvider } : {}),
                    ...(shouldResetSupplierForDraftProvider
                        ? {
                            selectedSupplierKey: buildNativeSupplierKey(nextSelectedProvider),
                            isGhostSupplier: false,
                            supplierMismatchReason: null,
                        }
                        : {}),
                };
            }, workspaceIdentity));
        },
        clearGroupedDraftTask: (workspacePath: string, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => current.groupedDraftTask ? { ...current, groupedDraftTask: null } : current, workspaceIdentity));
        },
        bindRuntimeProvider: (workspacePath: string, provider: LCodeProvider, workspaceIdentity?: string) => set((state) => updateWorkspaceState(state, workspacePath, (current) => ({ ...current, selectedProvider: normalizeAgentProviderToLCodeAgent(provider), }), workspaceIdentity)),
        setModelSelectionResolution: (workspacePath: string, resolution: Pick<ModelSelectionResolution, "selectedSupplierKey" | "isGhostSupplier" | "supplierMismatchReason">, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({
                ...current,
                selectedSupplierKey: resolution.selectedSupplierKey,
                isGhostSupplier: resolution.isGhostSupplier,
                supplierMismatchReason: resolution.supplierMismatchReason,
            }), workspaceIdentity));
        },
        setWorkspaceInitState: (workspacePath: string, status: LCodeWorkspaceInitStatus, error?: string | null, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({
                ...current,
                workspaceInit: { ...getWorkspaceInitState(current), status, error: error ?? null, },
            }), workspaceIdentity));
        },
        setWorkspaceInitAttempts: (workspacePath: string, attempts: number, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({
                ...current,
                workspaceInit: { ...getWorkspaceInitState(current), attempts, },
            }), workspaceIdentity));
        },
        setTaskState: (workspacePath: string, status: LCodeTaskRuntimeStatus, error?: string | null, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({
                ...current,
                draftRuntime: { status, error: error ?? null, },
            }), workspaceIdentity));
        },
        setDraftError: (workspacePath: string, error: LCodeUiError | null, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({ ...current, draftError: error, }), workspaceIdentity));
        },
        startModelSwitch: (workspacePath: string, requestId: string, stage: ModelSwitchStage = "settingModel", workspaceIdentity?: string, options?: { pending?: boolean; }) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({
                ...current,
                modelSwitchRequestId: requestId,
                modelSwitchPending: options?.pending ?? true,
                modelSwitchStage: stage,
            }), workspaceIdentity));
        },
        updateModelSwitchStage: (workspacePath: string, requestId: string, stage: ModelSwitchStage, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                if (current.modelSwitchRequestId !== requestId) {
                    return current;
                }
                return { ...current, modelSwitchStage: stage, };
            }, workspaceIdentity));
        },
        finishModelSwitch: (workspacePath: string, requestId: string, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                if (current.modelSwitchRequestId !== requestId) {
                    return current;
                }
                return {
                    ...current,
                    modelSwitchRequestId: null,
                    modelSwitchPending: false,
                    modelSwitchStage: "idle",
                };
            }, workspaceIdentity));
        },
        setConfigOptions: (workspacePath: string, options: LCodeConfigOption[], workspaceIdentity?: string) => {
            set((state) => {
                const current = getWorkspaceState(state, workspacePath, workspaceIdentity);
                const normalizedOptions = normalizeConfigOptions(options);
                const skipped = areConfigOptionsEquivalent(current.configOptions, normalizedOptions);
                if (skipped) {
                    return state;
                }
                return updateWorkspaceState(state, workspacePath, (current) => ({ ...current, configOptions: normalizedOptions, }), workspaceIdentity);
            });
        },
        setConfigOptionsStatus: (workspacePath: string, status: "idle" | "loading" | "ready" | "error", workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({ ...current, configOptionsStatus: status, }), workspaceIdentity));
        },
        setSlashCommands: (workspacePath: string, commands: LCodeSlashCommand[], workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({ ...current, slashCommands: commands, }), workspaceIdentity));
        },
        setCurrentModeId: (workspacePath: string, modeId: string | null, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                const nextConfigOptions = updateCurrentModeConfigOption(current.configOptions, modeId);
                const activeTaskPatch = updateActiveTaskConfigOptions(current, (options) => updateCurrentModeConfigOption(options, modeId));
                if (nextConfigOptions === current.configOptions && !activeTaskPatch) {
                    return current;
                }
                return { ...current, configOptions: nextConfigOptions, ...activeTaskPatch, };
            }, workspaceIdentity));
        },
        bumpTaskListVersion: (workspacePath: string, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({ ...current, taskListVersion: current.taskListVersion + 1, }), workspaceIdentity));
        },
        setTaskListCache: (workspacePath: string, tasks: LCodeTaskMeta[], workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => ({ ...current, taskListCache: tasks, taskUnreadByTaskId: current.taskUnreadByTaskId, }), workspaceIdentity));
        },
        setTaskUnreadIndicator: (workspacePath: string, taskId: string, hasUnread: boolean, workspaceIdentity?: string) => {
            set((state) => updateWorkspaceState(state, workspacePath, (current) => {
                const optimisticTaskMeta = current.optimisticTaskListByTaskId[taskId];
                const cachedTaskMeta = current.taskListCache?.find((task) => task.taskId === taskId);
                const baseTaskMeta = optimisticTaskMeta ?? cachedTaskMeta;
                const currentHasUnread = current.taskUnreadByTaskId[taskId] === true;
                const currentUnreadAt = optimisticTaskMeta?.unreadAt ?? cachedTaskMeta?.unreadAt;
                if (hasUnread) {
                    const nextUnreadAt = baseTaskMeta?.unreadAt ?? Date.now();
                    if (currentHasUnread && currentUnreadAt === nextUnreadAt) {
                        return current;
                    }
                    const nextOptimisticTaskListByTaskId = baseTaskMeta
                        ? {
                            ...current.optimisticTaskListByTaskId,
                            [taskId]: { ...baseTaskMeta, unreadAt: nextUnreadAt, },
                        }
                        : current.optimisticTaskListByTaskId;
                    return {
                        ...current,
                        optimisticTaskListByTaskId: nextOptimisticTaskListByTaskId,
                        taskUnreadByTaskId: { ...current.taskUnreadByTaskId, [taskId]: true, },
                    };
                }
                if (!currentHasUnread && currentUnreadAt === undefined) {
                    return current;
                }
                const { [taskId]: _removedTaskUnread, ...restTaskUnreadByTaskId } = current.taskUnreadByTaskId;
                const nextOptimisticTaskListByTaskId = baseTaskMeta
                    ? {
                        ...current.optimisticTaskListByTaskId,
                        [taskId]: { ...baseTaskMeta, unreadAt: undefined, },
                    }
                    : current.optimisticTaskListByTaskId;
                return {
                    ...current,
                    optimisticTaskListByTaskId: nextOptimisticTaskListByTaskId,
                    taskUnreadByTaskId: restTaskUnreadByTaskId,
                };
            }, workspaceIdentity));
        },
    };
}
