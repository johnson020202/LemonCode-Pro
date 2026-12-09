import { pendingCommandRegistry } from "@/v4/pendingCommandRegistry.js";
import { discardComposerAttachmentScope } from "@/store/composerAttachmentUploadStore.js";
import { useDraftExecutionStore } from "@/store/draftExecutionStore.js";
import { useCallback, useEffect, useState } from "react";
import { DesktopCommandIds, createLocalProject, createUuid, isSameLocalProjectPath, localProjectPathKey, type AppSettings, type IPlatformService, type LocalProjectCreateRequest, type LocalProjectRemoveRequest, type RemoteTarget, type UserInfo, type LCodeTaskClientMode } from "@lcode/shared";
import type { IServiceAccessor } from "@lcode/services";
import type { CreateTaskRequest } from "@/app-shell/types.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { reportAppTelemetryEvent } from "@/lib/appTelemetry.js";
import { resolveLogoutProviderFamilyDomain } from "@/lib/providerFamilyDomainSettings.js";
import { isRendererReloadNavigation } from "@/lib/rendererNavigation.js";
import { parseWslUncWorkspacePath } from "@/lib/wslUncWorkspace.js";
import { logger } from "@/logger.js";
import { openFolderFromWorkspaceEntry } from "@/root/openWorkspaceFolderEntry.js";
import { buildLocalProjectRemovalPatch } from "@/localProjectLifecycle.js";
import { useConversationWorkspaceActions } from "@/root/useConversationWorkspaceActions.js";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { isWorkspaceReadOnly, type TabStore, type TabStoreState, type WorkspaceTabOptions } from "@/store/tabStore.js";
import type { RootProps } from "@/root/types.js";
import { hadPersistedPaneLayoutAtModuleLoad, INITIAL_PANE_LAYOUT, usePaneLayoutStore } from "@/v4/paneLayoutStore.js";
import { resolveWorkbenchNewTaskTarget } from "@/v4/workbenchNewTaskTarget.js";
import type { WorkbenchNewTaskTarget } from "@/v4/workbenchNewTaskTarget.js";
import { useWorkbenchGroupStore } from "@/v4/workbenchGroupStore.js";
import { readV4ComposerDraft, persistV4ComposerDraft, V4_DRAFT_SCOPE_ROOT } from "@/v4/composer/composerDraftStore.js";
interface OpenRemoteConnectionPreference { preferredKind?: RemoteTarget["kind"]; preferredWslDistro?: string; }
interface NewTaskTargetResolution { workspacePath: string; workspaceIdentity: string | null; }
function resolveNewTaskTargetFromRequest(request: CreateTaskRequest | undefined, resolveFallback: () => WorkbenchNewTaskTarget | null): NewTaskTargetResolution | null {
    const targetWorkspace = typeof request === "string" || !request ? undefined : request.targetWorkspace;
    if (targetWorkspace) {
        return { workspacePath: targetWorkspace.workspacePath, workspaceIdentity: targetWorkspace.workspaceIdentity ?? null, };
    }
    const fallback = resolveFallback();
    if (!fallback) {
        return null;
    }
    return { workspacePath: fallback.workspacePath, workspaceIdentity: fallback.workspaceIdentity ?? null, };
}
export function useRootWorkspaceActions({ intl, platform, services, tabStoreApi, addTab, activeWorkspacePath, activeWorkspaceIdentity, supportsSettings, allowOpenWorkspace, preferDirectoryBrowser, openDirectoryBrowser, refreshProviderState, updateAppSettings, setOAuthError, setUser, onProviderFamilyDomainClearedAfterLogout, userId, onOpenRemoteConnection, workbenchGroupClientMode = "desktop-continuous", }: {
    intl: ReturnType<typeof import("@/i18n/IntlProvider.js").useLCodeIntl>["intl"];
    platform: IPlatformService;
    services: IServiceAccessor;
    tabStoreApi: TabStore;
    addTab: TabStoreState["addTab"];
    activeWorkspacePath: string | null;
    activeWorkspaceIdentity: string | null;
    supportsSettings: boolean;
    allowOpenWorkspace: NonNullable<RootProps["allowOpenWorkspace"]>;
    preferDirectoryBrowser: boolean;
    openDirectoryBrowser?: () => void;
    refreshProviderState: () => Promise<void>;
    updateAppSettings: (patch: Partial<AppSettings>) => Promise<void>;
    setOAuthError: (error: string | null) => void;
    setUser: (user: UserInfo | null) => void;
    onProviderFamilyDomainClearedAfterLogout?: () => void;
    userId?: string;
    onOpenRemoteConnection?: (preference?: OpenRemoteConnectionPreference) => void;
    workbenchGroupClientMode?: LCodeTaskClientMode;
}) {
    const [workspaceActionError, setWorkspaceActionError] = useState<string | null>(null);
    const requestConfirmation = useConfirmDialog();
    const { handleSelectConversationWorkspace, handleResolveConversationWorkspace, handleEnsureConversationWorkspace, handleCreateConversationTask, } = useConversationWorkspaceActions({ services, addTab, setWorkspaceActionError, });
    useEffect(() => {
        useWorkbenchGroupStore.getState().configureClientMode(workbenchGroupClientMode);
        if (workbenchGroupClientMode === "desktop-continuous" && !isRendererReloadNavigation()) {
            const workbenchState = useWorkbenchGroupStore.getState();
            const activeGroup = workbenchState.activeGroupId
                ? workbenchState.groups[workbenchState.activeGroupId]
                : null;
            const activeGroupWasRestored = Boolean(activeGroup &&
                [activeGroup.primaryBinding, ...Object.values(activeGroup.panes)].some((binding) => binding.restoredUnvalidated));
            if (activeGroupWasRestored) {
                workbenchState.deactivateActiveGroup();
            }
            if (hadPersistedPaneLayoutAtModuleLoad()) {
                usePaneLayoutStore.getState().resetToPrimaryPane();
            }
        }
    }, [workbenchGroupClientMode]);
    const startDraftInWorkspace = useCallback((workspacePath: string, workspaceIdentity?: string) => {
        if (workbenchGroupClientMode === "desktop-continuous") {
            useWorkbenchGroupStore.getState().deactivateActiveGroup();
            usePaneLayoutStore.getState().resetToPrimaryPane();
        }
        useLCodeSessionStore.getState().startDraft(workspacePath, undefined, workspaceIdentity);
    }, [workbenchGroupClientMode]);
    const startNewTaskFromActiveWorkspace = useCallback((source: string, request?: CreateTaskRequest) => {
        const state = tabStoreApi.getState();
        const { activeWorkspacePath: currentActiveWorkspacePath, activeWorkspaceIdentity: currentActiveWorkspaceIdentity, activateTabByPath: focusWorkspace, } = state;
        const workbenchGroupState = useWorkbenchGroupStore.getState();
        const activeGroup = workbenchGroupClientMode === "desktop-continuous" && workbenchGroupState.activeGroupId
            ? (workbenchGroupState.groups[workbenchGroupState.activeGroupId] ?? null)
            : null;
        const newTaskTarget = resolveNewTaskTargetFromRequest(request, () => resolveWorkbenchNewTaskTarget({
            activeWorkspacePath: currentActiveWorkspacePath,
            activeWorkspaceIdentity: currentActiveWorkspaceIdentity,
            activeGroup,
            paneLayout: workbenchGroupClientMode === "desktop-continuous"
                ? usePaneLayoutStore.getState()
                : INITIAL_PANE_LAYOUT,
        }));
        if (typeof request === "object" &&
            request.expectedWorkspaceKey &&
            request.expectedWorkspaceKey !==
                (newTaskTarget?.workspaceIdentity?.trim() || newTaskTarget?.workspacePath)) {
            return;
        }
        if (!newTaskTarget) {
            logger.error(`[Root] ${source} failed: no active workspace`);
            setWorkspaceActionError(intl.formatMessage({ id: "workspace.noActiveForNewTask" }));
            return;
        }
        if (isWorkspaceReadOnly(state, newTaskTarget.workspacePath, newTaskTarget.workspaceIdentity ?? undefined)) {
            return;
        }
        if (!focusWorkspace(newTaskTarget.workspacePath, newTaskTarget.workspaceIdentity
            ? { workspaceIdentity: newTaskTarget.workspaceIdentity }
            : undefined)) {
            addTab(newTaskTarget.workspacePath, newTaskTarget.workspaceIdentity
                ? { workspaceIdentity: newTaskTarget.workspaceIdentity }
                : undefined);
        }
        setWorkspaceActionError(null);
        const provider = typeof request === "string" ? request : request?.provider;
        const groupedDraftPlacement = typeof request === "string" ? undefined : request?.groupedDraftPlacement;
        const rawInitialPrompt = typeof request === "string" ? undefined : request?.initialPrompt;
        const initialPrompt = rawInitialPrompt?.trim() ? rawInitialPrompt : undefined;
        const initialPromptMention = typeof request === "string" ? undefined : request?.initialPromptMention;
        logger.info(`[Root] ${source}:`, newTaskTarget.workspacePath, provider ?? "default-provider");
        useWorkbenchGroupStore.getState().deactivateActiveGroup();
        usePaneLayoutStore.getState().resetToPrimaryPane();
        const draftScope = newTaskTarget.workspaceIdentity?.trim() || newTaskTarget.workspacePath;
        const executionDraft = useDraftExecutionStore.getState().drafts[draftScope];
        const hasAcceptedCreation = Boolean(executionDraft?.requestId ||
            (executionDraft?.creationEnvelope &&
                pendingCommandRegistry
                    .list(null)
                    .some((entry) => entry.commandId === executionDraft.creationEnvelope?.commandId)));
        if (!hasAcceptedCreation) {
            discardComposerAttachmentScope(`${draftScope}\0${V4_DRAFT_SCOPE_ROOT}`);
            persistV4ComposerDraft(newTaskTarget.workspacePath, newTaskTarget.workspaceIdentity ?? undefined, V4_DRAFT_SCOPE_ROOT, {
                ...readV4ComposerDraft(newTaskTarget.workspacePath, newTaskTarget.workspaceIdentity ?? undefined, V4_DRAFT_SCOPE_ROOT),
                text: "",
                editorStateJson: undefined,
                mention: undefined,
            });
            useDraftExecutionStore.getState().reset(draftScope);
        }
        useLCodeSessionStore
            .getState()
            .startDraft(newTaskTarget.workspacePath, provider, newTaskTarget.workspaceIdentity ?? undefined, {
            groupedDraftPlacement,
            resetDraft: !hasAcceptedCreation,
            createSource: typeof request === "string" ? undefined : request?.createSource,
        });
        if (initialPrompt) {
            persistV4ComposerDraft(newTaskTarget.workspacePath, newTaskTarget.workspaceIdentity ?? undefined, V4_DRAFT_SCOPE_ROOT, { text: initialPrompt, ...(initialPromptMention ? { mention: initialPromptMention } : {}), });
            useLCodeSessionStore
                .getState()
                .requestComposerTextInsert(newTaskTarget.workspacePath, initialPrompt, newTaskTarget.workspaceIdentity ?? undefined, initialPromptMention);
        }
    }, [addTab, intl, tabStoreApi, workbenchGroupClientMode]);
    const handleLogout = useCallback(async () => {
        let runningAgentSessionCount: number | null = null;
        try {
            const sessionActivity = await platform.getDesktopSessionActivity?.();
            runningAgentSessionCount =
                typeof sessionActivity?.runningAgentSessionCount === "number"
                    ? sessionActivity.runningAgentSessionCount
                    : null;
        }
        catch (error) {
            logger.warn("[Root] \u67E5\u8BE2\u684C\u9762\u8FD0\u884C\u4E2D\u4F1A\u8BDD\u6570\u91CF\u5931\u8D25\uFF0C\u4F7F\u7528\u4FDD\u5B88\u9000\u51FA\u767B\u5F55\u6587\u6848", { error });
        }
        const confirmed = await requestConfirmation({
            title: intl.formatMessage({ id: "logout.confirm.title" }),
            description: runningAgentSessionCount !== null && runningAgentSessionCount > 0
                ? intl.formatMessage({ id: "logout.confirm.descriptionWithRunningSessions" }, { count: String(runningAgentSessionCount) })
                : intl.formatMessage({ id: "logout.confirm.descriptionDefault" }),
            confirmLabel: intl.formatMessage({ id: "logout.confirm.ok" }),
            cancelLabel: intl.formatMessage({ id: "logout.confirm.cancel" }),
        });
        if (!confirmed) {
            return;
        }
        void reportAppTelemetryEvent(platform, {
            elementName: "app_user_logout",
            eventRegion: "app_profile",
            eventType: "ck",
            eventExtraDetail: {},
            userId,
        }, "Root");
        const settingsBeforeLogout = await services.settingService.get();
        const nextProviderFamilyDomain = resolveLogoutProviderFamilyDomain({ currentDomain: settingsBeforeLogout.providerFamilyDomain, });
        await services.oauthService.logout();
        await updateAppSettings({
            providerFamilyDomain: (nextProviderFamilyDomain ?? "") as AppSettings["providerFamilyDomain"],
            providerFamilyDomainUpdatedAt: Date.now(),
            providerFamilyDomainMigrated: true,
        });
        if (!nextProviderFamilyDomain) {
            onProviderFamilyDomainClearedAfterLogout?.();
        }
        setOAuthError(null);
        setUser(null);
        await refreshProviderState();
        await platform.executeDesktopCommand(DesktopCommandIds.ClearCodingPlanWebviewStorage);
        await platform.executeDesktopCommand(DesktopCommandIds.RelaunchApp);
    }, [
        intl,
        requestConfirmation,
        refreshProviderState,
        onProviderFamilyDomainClearedAfterLogout,
        platform,
        services.oauthService,
        services.modelSelectionService,
        services.settingService,
        setOAuthError,
        setUser,
        updateAppSettings,
        userId,
    ]);
    const handleSelectProject = useCallback(async (path: string, tabOptions?: WorkspaceTabOptions) => {
        logger.info("[Root] handleSelectProject called with path:", path);
        try {
            const wslUncWorkspace = parseWslUncWorkspacePath(path);
            if (wslUncWorkspace && onOpenRemoteConnection) {
                const shouldOpenWslConnection = await requestConfirmation({
                    title: intl.formatMessage({ id: "workspace.wslUncPrompt.title" }),
                    description: intl.formatMessage({ id: "workspace.wslUncPrompt.description" }, { path, }),
                    confirmLabel: intl.formatMessage({ id: "workspace.wslUncPrompt.openWsl" }),
                    cancelLabel: intl.formatMessage({ id: "workspace.wslUncPrompt.continuePath" }),
                });
                if (shouldOpenWslConnection) {
                    logger.info("[Root] \u7528\u6237\u9009\u62E9\u901A\u8FC7 WSL \u8FDC\u7A0B\u8FDE\u63A5\u6253\u5F00 UNC \u5DE5\u4F5C\u533A", { distro: wslUncWorkspace.distro, path, });
                    onOpenRemoteConnection({ preferredKind: "wsl", preferredWslDistro: wslUncWorkspace.distro, });
                    return;
                }
            }
            const result = await platform.activateOrSetWorkspace(path);
            if (result.activated) {
                logger.info("[Root] \u76EE\u5F55\u5DF2\u5728\u5176\u4ED6\u7A97\u53E3\u6253\u5F00\uFF0C\u5DF2\u6FC0\u6D3B\u8BE5\u7A97\u53E3\u5BF9\u5E94 tab\uFF0C\u8DF3\u8FC7\u91CD\u590D\u6253\u5F00");
                return;
            }
            addTab(path, tabOptions);
            startDraftInWorkspace(path);
            setWorkspaceActionError(null);
            if (supportsSettings) {
                logger.info("[Root] calling settingService.get()...");
                const settings = await services.settingService.get();
                const updated = [ path, ...settings.recentProjects.filter((projectPath) => projectPath !== path), ].slice(0, 10);
                await services.settingService.update({ recentProjects: updated });
                logger.info("[Root] settingService.update() done");
            }
        }
        catch (err) {
            logger.error("[Root] handleSelectProject error:", err);
        }
    }, [
        addTab,
        intl,
        onOpenRemoteConnection,
        platform,
        requestConfirmation,
        services.settingService,
        startDraftInWorkspace,
        supportsSettings,
    ]);
    const handleOpenWorkspace = useCallback(() => {
        if (!allowOpenWorkspace) {
            logger.info("[Root] \u5F53\u524D\u6A21\u5F0F\u4E0D\u652F\u6301\u6253\u5F00\u5176\u4ED6\u5DE5\u4F5C\u533A\uFF0C\u5DF2\u5FFD\u7565\u8BF7\u6C42");
            return;
        }
        setWorkspaceActionError(null);
        if (preferDirectoryBrowser) {
            void openFolderFromWorkspaceEntry({
                preferDirectoryBrowser,
                openDirectoryBrowser,
                selectDirectory: () => platform.selectDirectory(),
                onSelectProject: (path) => {
                    void handleSelectProject(path);
                },
            });
            return;
        }
        if (!supportsSettings) {
            void handleEnsureConversationWorkspace().catch((error) => {
                logger.error("[Root] \u521B\u5EFA\u5BF9\u8BDD workspace \u5931\u8D25", { error });
            });
            return;
        }
        void openFolderFromWorkspaceEntry({
            selectDirectory: () => platform.selectDirectory(),
            onSelectProject: (path) => {
                void handleSelectProject(path);
            },
        });
    }, [
        allowOpenWorkspace,
        handleEnsureConversationWorkspace,
        handleSelectProject,
        openDirectoryBrowser,
        platform,
        preferDirectoryBrowser,
        supportsSettings,
    ]);
    const handleCreateLocalProject = useCallback(async (request: LocalProjectCreateRequest) => {
        if (!allowOpenWorkspace || !supportsSettings) {
            throw new Error(intl.formatMessage({ id: "chat.empty.createProject.unsupported" }));
        }
        const settings = await services.settingService.get();
        const project = createLocalProject({ id: createUuid(), name: request.name, sourceFolderPaths: request.sourceFolderPaths, });
        const conflictingProject = settings.localProjects.find((candidate) => isSameLocalProjectPath(candidate.primaryFolderPath, project.primaryFolderPath));
        if (conflictingProject) {
            throw new Error(intl.formatMessage({ id: "chat.empty.createProject.duplicatePrimary" }));
        }
        const primaryFolderKey = localProjectPathKey(project.primaryFolderPath);
        await updateAppSettings({
            localProjects: [project, ...settings.localProjects],
            recentProjects: [
                project.primaryFolderPath,
                ...settings.recentProjects.filter((path) => localProjectPathKey(path) !== primaryFolderKey),
            ].slice(0, 10),
        });
        await handleSelectProject(project.primaryFolderPath, { workspacePurpose: "project", localProjectId: project.id, });
    }, [
        allowOpenWorkspace,
        handleSelectProject,
        intl,
        services.settingService,
        supportsSettings,
        updateAppSettings,
    ]);
    const handleRemoveLocalProject = useCallback(async (request: LocalProjectRemoveRequest) => {
        if (!supportsSettings) {
            return;
        }
        if (!request.projectId?.trim() && !request.workspacePath.trim()) {
            return;
        }
        const settings = await services.settingService.get();
        const patch = buildLocalProjectRemovalPatch(settings, request);
        if (!patch) {
            return;
        }
        await updateAppSettings(patch);
    }, [services.settingService, supportsSettings, updateAppSettings]);
    const handleCreateScratchWorkspace = useCallback(async (name: string) => {
        if (!allowOpenWorkspace) {
            logger.info("[Root] \u5F53\u524D\u6A21\u5F0F\u4E0D\u652F\u6301\u4ECE\u7A7A\u6001\u83DC\u5355\u521B\u5EFA\u5DE5\u4F5C\u533A\uFF0C\u5DF2\u5FFD\u7565\u8BF7\u6C42");
            return null;
        }
        const result = await services.fileService.createScratchWorkspace({ name });
        await handleSelectProject(result.path);
        return result.path;
    }, [allowOpenWorkspace, handleSelectProject, services.fileService]);
    const handleCreateTask = useCallback((request?: CreateTaskRequest) => {
        startNewTaskFromActiveWorkspace("sidebar new task", request);
    }, [startNewTaskFromActiveWorkspace]);
    const handleBackFromSettings = useCallback(() => {
        if (!activeWorkspacePath) {
            return;
        }
        tabStoreApi
            .getState()
            .activateTabByPath(activeWorkspacePath, activeWorkspaceIdentity ? { workspaceIdentity: activeWorkspaceIdentity } : undefined);
    }, [activeWorkspaceIdentity, activeWorkspacePath, tabStoreApi]);
    return {
        workspaceActionError,
        setWorkspaceActionError,
        startDraftInWorkspace,
        startNewTaskFromActiveWorkspace,
        handleLogout,
        handleSelectProject,
        handleSelectConversationWorkspace,
        handleResolveConversationWorkspace,
        handleEnsureConversationWorkspace,
        handleCreateConversationTask,
        handleOpenWorkspace,
        handleCreateLocalProject,
        handleRemoveLocalProject,
        handleCreateScratchWorkspace,
        handleCreateTask,
        handleBackFromSettings,
    };
}
