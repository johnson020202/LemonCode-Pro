import type { Dispatch, SetStateAction } from "react";
import type { IPlatformService, RemoteWorkspaceSessionEntry } from "@lcode/shared";
import { stripRemoteTargetSecrets } from "@lcode/shared";
import type { IServiceAccessor } from "@lcode/services";
import { toast } from "@/components/ui/toast.js";
import { buildRemoteWorkspaceSessionMutation, buildRemoteWorkspaceIdentity, createRemoteTargetFromSnapshot, resolveRemoteWorkspaceSessionIdentity } from "@/lib/remoteWorkspaceHistory.js";
import { logger } from "@/logger.js";
import { bindRemoteWorkspaceIdentity, bindRemoteWorkspacePath } from "@/store/remoteWorkspaceSessionStore.js";
import { refreshRemotePinnedTasksForSession } from "@/store/remotePinnedTaskStore.js";
import { refreshRemoteTimelineTasksForSession } from "@/store/remoteTimelineTaskStore.js";
export type BindRemoteWorkspaceSessionContextFn = (params: { sessionId: string; workspacePath: string; workspaceIdentity: string; }) => Promise<void>;
type ManualReconnectRemoteWorkspaceParams = {
    sessionEntry: RemoteWorkspaceSessionEntry;
    activateTabByPath: (workspacePath: string, options?: { workspaceIdentity?: string; }) => boolean;
    setReconnectingRemoteWorkspaceKeys: Dispatch<SetStateAction<string[]>>;
    loadCredential: IServiceAccessor["credentialService"]["load"];
    connectRemoteWorkspaceTarget: (target: Parameters<IPlatformService["connectRemote"]>[0], requestId?: string, context?: Parameters<IPlatformService["connectRemote"]>[2]) => Promise<string>;
    resolveRemoteWorkspaceCanonicalPath: (sessionId: string, workspacePath: string) => Promise<string>;
    disposeRemoteWorkspaceSession: (sessionId: string) => Promise<void>;
    bindRemoteWorkspaceSessionContext: BindRemoteWorkspaceSessionContextFn;
    bindRemoteWorkspacePath: typeof bindRemoteWorkspacePath;
    bindRemoteWorkspaceIdentity: typeof bindRemoteWorkspaceIdentity;
    upsertWorkspaceTab: (workspacePath: string, options?: {
        remoteSessionId?: string;
        remoteTarget?: Parameters<IPlatformService["connectRemote"]>[0];
        workspaceIdentity?: string;
        localWorkspacePath?: string;
    }) => void;
    commitRemoteWorkspaceSessionMutation: (mutation: ReturnType<typeof buildRemoteWorkspaceSessionMutation>) => Promise<RemoteWorkspaceSessionEntry>;
    getRemoteSessions: () => RemoteWorkspaceSessionEntry[];
    logger: Pick<typeof logger, "warn">;
    toast: typeof toast;
    shouldKeepReconnectedWorkspace?: (context: Pick<RemoteWorkspaceSessionEntry, "workspacePath" | "workspaceIdentity">) => boolean;
    onWorkspaceActivated?: (target: { workspacePath: string; workspaceIdentity: string; }) => void;
    options?: ReconnectRemoteWorkspaceOptions;
};
export interface SshReconnectCredentials { password: string | null; privateKeyPassphrase: string | null; }
export interface ReconnectRemoteWorkspaceOptions {
    activateWorkspaceAfterReconnect?: boolean;
    showErrorToast?: boolean;
    requestId?: string;
    throwOnFailure?: boolean;
    sshCredentialsOverride?: SshReconnectCredentials;
    onSshHostReady?: (credentials: SshReconnectCredentials) => void;
}
export async function reconnectRemoteWorkspaceHistoryEntry({ sessionEntry, activateTabByPath, setReconnectingRemoteWorkspaceKeys, loadCredential, connectRemoteWorkspaceTarget, resolveRemoteWorkspaceCanonicalPath, disposeRemoteWorkspaceSession, bindRemoteWorkspaceSessionContext, bindRemoteWorkspacePath, bindRemoteWorkspaceIdentity, upsertWorkspaceTab, commitRemoteWorkspaceSessionMutation, getRemoteSessions, logger, toast, shouldKeepReconnectedWorkspace, onWorkspaceActivated, options, }: ManualReconnectRemoteWorkspaceParams): Promise<void> {
    const activateWorkspaceAfterReconnect = options?.activateWorkspaceAfterReconnect ?? true;
    const showErrorToast = options?.showErrorToast ?? true;
    const fallbackWorkspaceIdentity = resolveRemoteWorkspaceSessionIdentity(sessionEntry);
    const reconnectWorkspaceKey = fallbackWorkspaceIdentity?.trim() || sessionEntry.workspacePath;
    setReconnectingRemoteWorkspaceKeys((currentKeys) => currentKeys.includes(reconnectWorkspaceKey)
        ? currentKeys
        : [...currentKeys, reconnectWorkspaceKey]);
    let reconnectTarget = createRemoteTargetFromSnapshot(sessionEntry.target, { password: null, privateKeyPassphrase: null, });
    let resolvedWorkspacePath = sessionEntry.workspacePath;
    let resolvedWorkspaceIdentity = fallbackWorkspaceIdentity;
    try {
        const sshCredentials = options?.sshCredentialsOverride ?? {
            password: sessionEntry.target.kind === "ssh" && sessionEntry.target.passwordCredentialKey
                ? await loadCredential(sessionEntry.target.passwordCredentialKey)
                : null,
            privateKeyPassphrase: sessionEntry.target.kind === "ssh" && sessionEntry.target.privateKeyPassphraseCredentialKey
                ? await loadCredential(sessionEntry.target.privateKeyPassphraseCredentialKey)
                : null,
        };
        reconnectTarget = createRemoteTargetFromSnapshot(sessionEntry.target, sshCredentials);
        const sessionId = await connectRemoteWorkspaceTarget(reconnectTarget, options?.requestId, {
            workspacePath: sessionEntry.workspacePath,
            workspaceIdentity: fallbackWorkspaceIdentity,
            connectTrigger: "reconnect",
        });
        if (reconnectTarget.kind === "ssh") {
            options?.onSshHostReady?.(sshCredentials);
        }
        resolvedWorkspacePath = await resolveRemoteWorkspaceCanonicalPath(sessionId, sessionEntry.workspacePath);
        resolvedWorkspaceIdentity = buildRemoteWorkspaceIdentity(resolvedWorkspacePath, reconnectTarget);
        if (resolvedWorkspacePath !== sessionEntry.workspacePath ||
            resolvedWorkspaceIdentity !== fallbackWorkspaceIdentity) {
            try {
                await bindRemoteWorkspaceSessionContext({
                    sessionId,
                    workspacePath: resolvedWorkspacePath,
                    workspaceIdentity: resolvedWorkspaceIdentity,
                });
            }
            catch (error) {
                await disposeRemoteWorkspaceSession(sessionId);
                throw error;
            }
        }
        if (shouldKeepReconnectedWorkspace &&
            !shouldKeepReconnectedWorkspace({ workspacePath: resolvedWorkspacePath, workspaceIdentity: resolvedWorkspaceIdentity, })) {
            logger.warn("[Root] \u8FDC\u7A0B workspace \u5728\u91CD\u8FDE\u8FC7\u7A0B\u4E2D\u5DF2\u88AB\u79FB\u9664\uFF0C\u8DF3\u8FC7\u6062\u590D\u5E76\u56DE\u6536 session", { workspacePath: resolvedWorkspacePath, });
            await disposeRemoteWorkspaceSession(sessionId);
            return;
        }
        bindRemoteWorkspacePath(resolvedWorkspacePath, sessionId);
        bindRemoteWorkspaceIdentity(resolvedWorkspaceIdentity, sessionId);
        upsertWorkspaceTab(resolvedWorkspacePath, {
            remoteSessionId: sessionId,
            remoteTarget: stripRemoteTargetSecrets(reconnectTarget),
            workspaceIdentity: resolvedWorkspaceIdentity,
            localWorkspacePath: sessionEntry.localWorkspacePath,
        });
        if (activateWorkspaceAfterReconnect) {
            const activated = activateTabByPath(resolvedWorkspacePath, { workspaceIdentity: resolvedWorkspaceIdentity, });
            if (activated) {
                onWorkspaceActivated?.({ workspacePath: resolvedWorkspacePath, workspaceIdentity: resolvedWorkspaceIdentity, });
            }
        }
        await commitRemoteWorkspaceSessionMutation(buildRemoteWorkspaceSessionMutation({
            remoteSessions: getRemoteSessions(),
            workspacePath: resolvedWorkspacePath,
            localWorkspacePath: sessionEntry.localWorkspacePath,
            workspaceIdentity: resolvedWorkspaceIdentity,
            target: reconnectTarget,
            lastConnectionStatus: "connected",
            touchOpenedAt: true,
        }));
        await Promise.all([
            refreshRemotePinnedTasksForSession({ sessionId, workspacePath: resolvedWorkspacePath, workspaceIdentity: resolvedWorkspaceIdentity, }),
            refreshRemoteTimelineTasksForSession({ sessionId, workspacePath: resolvedWorkspacePath, workspaceIdentity: resolvedWorkspaceIdentity, }),
        ]);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn("[Root] \u624B\u52A8\u91CD\u8FDE\u8FDC\u7A0B workspace \u5931\u8D25", { workspacePath: resolvedWorkspacePath, error: message, });
        await commitRemoteWorkspaceSessionMutation(buildRemoteWorkspaceSessionMutation({
            remoteSessions: getRemoteSessions(),
            workspacePath: resolvedWorkspacePath,
            workspaceIdentity: resolvedWorkspaceIdentity,
            target: reconnectTarget,
            lastConnectionStatus: "failed",
            lastConnectionError: message,
            touchOpenedAt: false,
        }));
        if (showErrorToast) {
            toast(message);
        }
        if (options?.throwOnFailure) {
            throw error;
        }
    }
    finally {
        setReconnectingRemoteWorkspaceKeys((currentKeys) => currentKeys.filter((key) => key !== reconnectWorkspaceKey));
    }
}
