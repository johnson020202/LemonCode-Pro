import { buildNativeSupplierKey, LCODE_AGENT_PROVIDER, type LCodeApiRetryStatus, type ModelSelectionGhostReason, type ModelSelectionResolution, type LCodeWorkspaceInitStatus, type LCodeTaskRuntimeStatus, type LCodeProvider, type LCodeTaskMeta, type LCodeContextCacheUsage, type LCodeConfigOption, type LCodeSlashCommand, type LCodePermissionRequest, type LCodeElicitationRequest, type LCodeBackgroundTaskControlItem, type LCodeSessionActiveTurnKind, type LCodeContextUsageBreakdownItem, type InputId, type SessionCreateSource } from "@lcode/shared";
import type { LCodeUiError } from "@/lib/lcodeUiError.js";
import type { AutomationsNavigationTab, TaskNavigationHistory, WorkspaceNavEntry } from "@/lib/taskNavigationHistory.js";
import type { MentionCategory, MentionItemData } from "@/mentions/mentionTypes.js";
export interface WorkspaceInitState { status: LCodeWorkspaceInitStatus; error: string | null; attempts: number; }
export type GroupedDraftTaskPlacement = { type: "top"; } | { type: "group"; groupId: string; };
export interface GroupedDraftTaskState {
    draftId: string;
    workspacePath: string;
    workspaceIdentity?: string;
    placement: GroupedDraftTaskPlacement;
    createdAt: number;
}
export interface TaskRuntimeState {
    status: LCodeTaskRuntimeStatus;
    error: string | null;
    provider?: LCodeProvider;
    contextWindow: number | null;
    usage: TaskUsageState | null;
    apiRetry: LCodeApiRetryStatus | null;
    backgroundTaskControls: LCodeBackgroundTaskControlItem[];
    activeTurnKind?: LCodeSessionActiveTurnKind;
    activeInputId?: InputId;
    activeInputOwnerClientId?: string;
}
export interface DraftRuntimeState { status: LCodeTaskRuntimeStatus; error: string | null; }
export interface TaskUsageState {
    used: number;
    size: number;
    cost?: { amount: number; currency: string; } | null;
    cache?: LCodeContextCacheUsage;
    breakdown?: LCodeContextUsageBreakdownItem[];
}
export interface ElicitationAnswerDraft { selectedValues: string[]; customAnswer: string; }
export interface ElicitationFormDraft { questionIndex: number; drafts: Record<string, ElicitationAnswerDraft>; }
export interface TaskUiState {
    permissionRequest: LCodePermissionRequest | null;
    pendingPermissionRequests: LCodePermissionRequest[];
    elicitationRequest: LCodeElicitationRequest | null;
    pendingElicitationRequests: LCodeElicitationRequest[];
    elicitationFormDraftsByRequestId: Record<string, ElicitationFormDraft>;
    error: LCodeUiError | null;
}
export type ModelSwitchStage = "idle" | "settingModel" | "fallbackConfigOption" | "applyingCustomProvider" | "restartingRuntime" | "syncingSession" | "persistingWorkspace";
export type ConfigOptionsStatus = "idle" | "loading" | "ready" | "error";
export interface ComposerMentionPrefill {
    id: string;
    category: MentionCategory;
    label: string;
    value: string;
    markdown: string;
    description?: string;
    data?: MentionItemData;
}
export interface ComposerTextInsertRequest {
    requestId: number;
    text: string;
    mention?: ComposerMentionPrefill;
    mode?: "replace" | "prepend-if-missing";
}
export interface TimelineBottomRequest { requestId: number; taskId: string; }
export interface WorkspaceLCodeUIState {
    activeTaskId: string | null;
    workspaceInit: WorkspaceInitState;
    draftRuntime: DraftRuntimeState;
    draftSessionId: string | null;
    draftRuntimeInvalidationVersion: number;
    composerTextInsertVersion: number;
    composerTextInsertRequest: ComposerTextInsertRequest | null;
    timelineBottomRequestVersion: number;
    timelineBottomRequest: TimelineBottomRequest | null;
    draftError: LCodeUiError | null;
    modelSwitchRequestId: string | null;
    modelSwitchPending: boolean;
    modelSwitchStage: ModelSwitchStage;
    taskRuntimeByTaskId: Record<string, TaskRuntimeState>;
    taskUiByTaskId: Record<string, TaskUiState>;
    taskConfigOptionsByTaskId: Record<string, LCodeConfigOption[]>;
    taskConfigOptionsStatusByTaskId: Record<string, ConfigOptionsStatus>;
    taskUnreadByTaskId: Record<string, boolean>;
    optimisticTaskListByTaskId: Record<string, LCodeTaskMeta>;
    groupedDraftTask: GroupedDraftTaskState | null;
    draftCreateSource: SessionCreateSource;
    promotedGroupedDraftTaskByTaskId: Record<string, GroupedDraftTaskState>;
    selectedProvider: LCodeProvider;
    selectedSupplierKey: string;
    isGhostSupplier: boolean;
    supplierMismatchReason: ModelSelectionGhostReason | null;
    configOptions: LCodeConfigOption[] | null;
    configOptionsStatus: ConfigOptionsStatus;
    slashCommands: LCodeSlashCommand[];
    taskListVersion: number;
    taskListCache: LCodeTaskMeta[] | null;
    draftFocusVersion: number;
    draftResetVersion: number;
}
export interface LCodeSessionStoreState {
    workspaces: Record<string, WorkspaceLCodeUIState>;
    getWorkspaceState: (workspacePath: string, workspaceIdentity?: string) => WorkspaceLCodeUIState;
    setActiveTaskId: (workspacePath: string, id: string | null, workspaceIdentity?: string) => void;
    promoteGroupedDraftTask: (workspacePath: string, taskId: string, draft: GroupedDraftTaskState, workspaceIdentity?: string) => void;
    clearPromotedGroupedDraftTask: (workspacePath: string, taskId: string, workspaceIdentity?: string) => void;
    setDraftSessionId: (workspacePath: string, sessionId: string | null, workspaceIdentity?: string) => void;
    invalidateDraftRuntime: (workspacePath: string, workspaceIdentity?: string) => void;
    requestComposerTextInsert: (workspacePath: string, text: string, workspaceIdentity?: string, mention?: ComposerMentionPrefill, mode?: "replace" | "prepend-if-missing") => number;
    clearComposerTextInsertRequest: (workspacePath: string, requestId: number, workspaceIdentity?: string) => void;
    requestTimelineBottom: (workspacePath: string, taskId: string, workspaceIdentity?: string) => number;
    clearTimelineBottomRequest: (workspacePath: string, requestId: number, workspaceIdentity?: string) => void;
    startDraft: (workspacePath: string, provider?: LCodeProvider, workspaceIdentity?: string, options?: { groupedDraftPlacement?: GroupedDraftTaskPlacement; createSource?: SessionCreateSource; resetDraft?: boolean; }) => void;
    clearGroupedDraftTask: (workspacePath: string, workspaceIdentity?: string) => void;
    bindRuntimeProvider: (workspacePath: string, provider: LCodeProvider, workspaceIdentity?: string) => void;
    setModelSelectionResolution: (workspacePath: string, resolution: Pick<ModelSelectionResolution, "selectedSupplierKey" | "isGhostSupplier" | "supplierMismatchReason">, workspaceIdentity?: string) => void;
    setWorkspaceInitState: (workspacePath: string, status: LCodeWorkspaceInitStatus, error?: string | null, workspaceIdentity?: string) => void;
    setWorkspaceInitAttempts: (workspacePath: string, attempts: number, workspaceIdentity?: string) => void;
    setTaskState: (workspacePath: string, status: LCodeTaskRuntimeStatus, error?: string | null, workspaceIdentity?: string) => void;
    setTaskRuntimeState: (workspacePath: string, taskId: string, status: LCodeTaskRuntimeStatus, error?: string | null, workspaceIdentity?: string, provider?: LCodeProvider) => void;
    setTaskUsage: (workspacePath: string, taskId: string, usage: TaskUsageState | null, workspaceIdentity?: string) => void;
    setTaskContextWindow: (workspacePath: string, taskId: string, contextWindow: number | null, workspaceIdentity?: string) => void;
    setTaskApiRetryStatus: (workspacePath: string, taskId: string, apiRetry: LCodeApiRetryStatus | null, workspaceIdentity?: string) => void;
    setTaskPermissionRequest: (workspacePath: string, taskId: string, request: LCodePermissionRequest | null, workspaceIdentity?: string) => void;
    removeTaskPermissionRequest: (workspacePath: string, taskId: string, requestId: string, workspaceIdentity?: string) => void;
    setTaskElicitationRequest: (workspacePath: string, taskId: string, request: LCodeElicitationRequest | null, workspaceIdentity?: string) => void;
    removeTaskElicitationRequest: (workspacePath: string, taskId: string, requestId: string, workspaceIdentity?: string) => void;
    setTaskElicitationFormDraft: (workspacePath: string, taskId: string, requestId: string, draft: ElicitationFormDraft, workspaceIdentity?: string) => void;
    removeTaskElicitationFormDraft: (workspacePath: string, taskId: string, requestId: string, workspaceIdentity?: string) => void;
    setTaskError: (workspacePath: string, taskId: string, error: LCodeUiError | null, workspaceIdentity?: string) => void;
    setDraftError: (workspacePath: string, error: LCodeUiError | null, workspaceIdentity?: string) => void;
    startModelSwitch: (workspacePath: string, requestId: string, stage?: ModelSwitchStage, workspaceIdentity?: string, options?: { pending?: boolean; }) => void;
    updateModelSwitchStage: (workspacePath: string, requestId: string, stage: ModelSwitchStage, workspaceIdentity?: string) => void;
    finishModelSwitch: (workspacePath: string, requestId: string, workspaceIdentity?: string) => void;
    setTaskConfigOptions: (workspacePath: string, taskId: string, options: LCodeConfigOption[], workspaceIdentity?: string, status?: ConfigOptionsStatus) => void;
    initializeBackgroundTaskRuntime: (workspacePath: string, params: { task: LCodeTaskMeta; provider: LCodeProvider; activeInputId: InputId; workspaceIdentity?: string; }) => void;
    upsertOptimisticTaskListItem: (workspacePath: string, task: LCodeTaskMeta, workspaceIdentity?: string) => void;
    removeOptimisticTaskListItem: (workspacePath: string, taskId: string, workspaceIdentity?: string) => void;
    removeTaskState: (workspacePath: string, taskId: string, workspaceIdentity?: string) => void;
    setConfigOptions: (workspacePath: string, options: LCodeConfigOption[], workspaceIdentity?: string) => void;
    setConfigOptionsStatus: (workspacePath: string, status: "idle" | "loading" | "ready" | "error", workspaceIdentity?: string) => void;
    setSlashCommands: (workspacePath: string, commands: LCodeSlashCommand[], workspaceIdentity?: string) => void;
    setCurrentModeId: (workspacePath: string, modeId: string | null, workspaceIdentity?: string) => void;
    bumpTaskListVersion: (workspacePath: string, workspaceIdentity?: string) => void;
    setTaskListCache: (workspacePath: string, tasks: LCodeTaskMeta[], workspaceIdentity?: string) => void;
    setTaskUnreadIndicator: (workspacePath: string, taskId: string, hasUnread: boolean, workspaceIdentity?: string) => void;
    taskNavHistory: TaskNavigationHistory;
    taskNavPushAutomations: (workspacePath: string, workspaceIdentity?: string, automationId?: string, automationTab?: AutomationsNavigationTab) => void;
    taskNavPushPluginStore: (workspacePath: string, workspaceIdentity?: string) => void;
    taskNavGoBack: () => WorkspaceNavEntry | null;
    taskNavGoForward: () => WorkspaceNavEntry | null;
    removeTaskFromNavHistory: (taskId: string) => void;
}
export const DEFAULT_WORKSPACE_INIT_STATE: WorkspaceInitState = { status: "idle", error: null, attempts: 0, };
const FALLBACK_PROVIDER: LCodeProvider = LCODE_AGENT_PROVIDER;
export const DEFAULT_TASK_UI_STATE: TaskUiState = {
    permissionRequest: null,
    pendingPermissionRequests: [],
    elicitationRequest: null,
    pendingElicitationRequests: [],
    elicitationFormDraftsByRequestId: {},
    error: null,
};
export const DEFAULT_TASK_RUNTIME_STATE: TaskRuntimeState = {
    status: "notReady",
    error: null,
    provider: undefined,
    contextWindow: null,
    usage: null,
    apiRetry: null,
    backgroundTaskControls: [],
    activeTurnKind: undefined,
    activeInputId: undefined,
    activeInputOwnerClientId: undefined,
};
export function createDefaultWorkspaceState(selectedProvider: LCodeProvider): WorkspaceLCodeUIState {
    return {
        activeTaskId: null,
        workspaceInit: { ...DEFAULT_WORKSPACE_INIT_STATE },
        draftRuntime: { status: "idle", error: null },
        draftSessionId: null,
        draftRuntimeInvalidationVersion: 0,
        composerTextInsertVersion: 0,
        composerTextInsertRequest: null,
        timelineBottomRequestVersion: 0,
        timelineBottomRequest: null,
        draftError: null,
        modelSwitchRequestId: null,
        modelSwitchPending: false,
        modelSwitchStage: "idle",
        taskRuntimeByTaskId: {},
        taskUiByTaskId: {},
        taskConfigOptionsByTaskId: {},
        taskConfigOptionsStatusByTaskId: {},
        taskUnreadByTaskId: {},
        optimisticTaskListByTaskId: {},
        groupedDraftTask: null,
        draftCreateSource: "session",
        promotedGroupedDraftTaskByTaskId: {},
        selectedProvider,
        selectedSupplierKey: buildNativeSupplierKey(selectedProvider),
        isGhostSupplier: false,
        supplierMismatchReason: null,
        configOptions: null,
        configOptionsStatus: "idle",
        slashCommands: [],
        taskListVersion: 0,
        taskListCache: null,
        draftFocusVersion: 0,
        draftResetVersion: 0,
    };
}
const DEFAULT_WORKSPACE_STATE = createDefaultWorkspaceState(FALLBACK_PROVIDER);
export function getDefaultWorkspaceState(): WorkspaceLCodeUIState {
    return DEFAULT_WORKSPACE_STATE;
}
