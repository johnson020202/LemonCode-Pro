import { createInMemorySessionEventStore } from "@lcode/adapters/storage";
import type { ModelSelection } from "@lcode/contracts";
import { lcodeProviderTestModelConnectivityParamsSchema, lcodeWorkspaceReadPresentationParamsSchema, type LCodeWorkspaceRef, type LCodeProviderTestModelConnectivityResult } from "@lcode/shared";
import type { LCodeApp, LCodeAppOptions } from "../app/types.js";
import { listProtocolSlashCommands } from "./slash-commands.js";
import { parseParams, ProtocolRequestError, type LCodeProtocolAgentServerContext, type LCodeProtocolSessionRecord } from "./server-types.js";
import { runSessionModelConfigMutation } from "../lcode-protocol-v4/model-config-mutation.js";
import { createProviderRuntimeHeadersPort } from "./provider-runtime-headers.js";
import { classifyModelConnectivityFailure } from "./connectivity-failure.js";
import { originWorkspaceRef } from "./workspace.js";
import { createProjectEnvironmentOverlayResolver } from "./project-environment-overlay.js";
export async function readWorkspacePresentation(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeWorkspaceReadPresentationParamsSchema, rawParams);
    return {
        workspace: params.workspace,
        mode: "build" as const,
        slashCommands: await listProtocolSlashCommands({
            dynamicWorkflowEnabled: context.appRuntimePreferences.dynamicWorkflowEnabled,
            env: context.deps.env,
            logger: context.logger,
            workingDirectory: params.workspace.workspacePath,
        }),
    };
}
export async function testProviderModelConnectivity(context: LCodeProtocolAgentServerContext, rawParams: unknown, abortSignal?: AbortSignal): Promise<LCodeProviderTestModelConnectivityResult> {
    const params = parseParams(lcodeProviderTestModelConnectivityParamsSchema, rawParams);
    await context.deps.refreshProviderRegistry?.("provider-connectivity");
    const active = Array.from(context.sessions.values()).find((record) => record.workspace.workspaceKey === params.workspace.workspaceKey);
    const app = active?.app ??
        (await createWorkspaceLCodeApp(context, params.workspace, {
            env: context.deps.env,
            eventStore: createInMemorySessionEventStore(),
            runtimeConfig: { workingDirectory: params.workspace.workspacePath },
            sessionStore: context.deps.sessionStore,
            version: context.deps.version,
        }));
    try {
        await app.testModelConnectivity({ selection: params.selection as ModelSelection, ...(params.mode ? { mode: params.mode } : {}), }, { abortSignal });
        return { success: true as const };
    }
    catch (error) {
        if (error instanceof ProtocolRequestError)
            throw error;
        return classifyModelConnectivityFailure(error, abortSignal);
    }
    finally {
        if (!active)
            await app.close?.();
    }
}
export async function createWorkspaceLCodeApp(context: LCodeProtocolAgentServerContext, workspace: LCodeWorkspaceRef, options: Omit<LCodeAppOptions, "providerRegistry">): Promise<LCodeApp> {
    const providerRuntimeHeadersPort = options.providerRuntimeHeadersPort ??
        createProviderRuntimeHeadersPort(context, originWorkspaceRef(workspace));
    return context.deps.createLCodeApp({
        ...options,
        resolveProjectEnvironmentOverlay: options.resolveProjectEnvironmentOverlay ??
            (workspace.environmentRef
                ? createProjectEnvironmentOverlayResolver(context, workspace, String(options.sessionId ?? ""))
                : undefined),
        projectEnvironmentRef: workspace.environmentRef,
        platform: context.deps.platform,
        providerRuntimeHeadersPort,
        runtimeConfig: {
            ...options.runtimeConfig,
            workspacePath: workspace.workspacePath,
            ...(workspace.remoteSessionId ? { remoteSessionId: workspace.remoteSessionId } : {}),
            ...(workspace.workspaceIdentity
                ? {
                    memory: { ...options.runtimeConfig?.memory, workspaceIdentity: workspace.workspaceIdentity, },
                }
                : {}),
            modelStreaming: options.runtimeConfig?.modelStreaming ?? "on",
        },
    });
}
export function hasSessionModelProvider(_context: LCodeProtocolAgentServerContext, record: Pick<LCodeProtocolSessionRecord, "app" | "workspace">, providerId: string): boolean {
    return record.app.listModels().some((model) => model.ref.providerId === providerId);
}
async function ensureSessionModelAvailableUnlocked(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord): Promise<boolean> {
    void context;
    void record;
    return false;
}
export async function ensureSessionModelAvailable(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord): Promise<boolean> {
    return runSessionModelConfigMutation(record.app, () => ensureSessionModelAvailableUnlocked(context, record));
}
export function resolveSessionModelContextWindow(_context: LCodeProtocolAgentServerContext, record: Pick<LCodeProtocolSessionRecord, "app" | "workspace" | "restoredModelSelection">): number | undefined {
    const selection = record.app.runtime.getSessionModelSelection() ?? record.restoredModelSelection;
    const value = selection && record.app.getModelOption?.(selection)?.contextWindow;
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}
