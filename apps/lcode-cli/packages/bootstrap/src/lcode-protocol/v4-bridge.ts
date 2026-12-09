import { type LCodeWorkspaceRef } from "@lcode/shared";
import { createExternalTurnFaultError } from "@lcode/core";
import { V4_NOTIFICATIONS } from "@lcode/shared/lcode-protocol-v4";
import { V4CommandExecutor } from "../lcode-protocol-v4/commands/executor.js";
import { lookupGlobalCreateSessionCommand } from "../lcode-protocol-v4/create-session-command-fact.js";
import type { V4CommandCoreHost } from "../lcode-protocol-v4/commands/types.js";
import { PersistentCommandIndex } from "../lcode-protocol-v4/persistent-command-index.js";
import { loadPersistentCommandFacts, savePersistentCommandFact } from "../lcode-protocol-v4/persistent-command-facts.js";
import { ConversationV4Gateway, V4CommandNotImplementedError } from "../lcode-protocol-v4/v4-gateway.js";
import type { SessionId } from "@lcode/contracts";
import { activateSessionForResume } from "./server-operations.js";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
import { createProtocolLogger } from "./server-types.js";
import { createV4QueueAutoDrain } from "./v4-bridge-queue-drain.js";
import { createV4QueryHost } from "./v4-bridge-query-host.js";
import { createV4AdmissionHost } from "./v4-bridge-admission-host.js";
import { createV4SessionHost } from "./v4-bridge-session-host.js";
import { createV4ForkHost } from "./v4-bridge-fork-host.js";
import { createV4SessionIndexHost } from "./v4-bridge-session-index.js";
import { isConversationInputAdmissionCommand } from "./v4-bridge-admission-input.js";
import { createV4ReadHost } from "./v4-bridge-read-host.js";
import { createV4HydrationHost } from "./v4-bridge-hydration.js";
export function createConversationV4Gateway(context: LCodeProtocolAgentServerContext): ConversationV4Gateway {
    const log = createProtocolLogger(context.deps)?.child({ module: "bootstrap.lcode_protocol_v4_gateway", });
    const persistentCommands = new PersistentCommandIndex({
        loadSession: async (sessionId) => {
            const live = context.sessions.get(sessionId);
            const stored = await context.deps.sessionStore?.getSession(sessionId as SessionId);
            if (!live && !stored)
                return null;
            const workspacePath = live?.workspace.workspacePath ?? stored?.directory;
            if (!workspacePath)
                return null;
            const workspaceIdentity = live?.workspace.workspaceIdentity ?? stored?.workspaceID;
            const facts = context.deps.sessionStore
                ? await loadPersistentCommandFacts(context.deps.sessionStore, sessionId as SessionId, { discardAdmittedOnLoad: !live, })
                : undefined;
            return {
                workspacePath,
                ...(workspaceIdentity ? { workspaceIdentity: String(workspaceIdentity) } : {}),
                ...(facts ? { facts } : {}),
            };
        },
    });
    let nativeExecutor: V4CommandExecutor;
    const autoDrainV4QueueIfReady = createV4QueueAutoDrain(context, (...args) => nativeExecutor.execute(...args));
    const coreHost: V4CommandCoreHost = {
        getRecord: (sessionId) => context.sessions.get(sessionId),
        interactions: context.v4Interactions,
        logger: {
            info: (message, fields) => context.logger?.info(message, fields),
            warn: (message, fields) => context.logger?.warn(message, fields),
        },
        ...createV4QueryHost(context),
        ...createV4AdmissionHost(context),
        recordPersistentCommandFact: async (sessionId, source, ack, metadata) => {
            const store = context.deps.sessionStore;
            const live = context.sessions.get(sessionId);
            const stored = await store?.getSession(sessionId as SessionId);
            if (!store || (!live && !stored)) {
                throw new Error("fault.command.persistentFactSessionNotFound");
            }
            await savePersistentCommandFact(store, sessionId as SessionId, source, ack, metadata);
            const workspacePath = live?.workspace.workspacePath ?? stored?.directory;
            if (!workspacePath)
                throw new Error("fault.command.persistentFactWorkspaceMissing");
            const workspaceIdentity = live?.workspace.workspaceIdentity ?? stored?.workspaceID;
            await persistentCommands.record({ workspacePath, ...(workspaceIdentity ? { workspaceIdentity: String(workspaceIdentity) } : {}), }, sessionId, source, ack);
        },
        ...createV4SessionHost(context, autoDrainV4QueueIfReady),
        ...createV4ForkHost(context),
    };
    nativeExecutor = new V4CommandExecutor(coreHost);
    return new ConversationV4Gateway({
        cliVersion: context.deps.version,
        sessionExists: (sessionId) => context.sessions.has(sessionId),
        onDebug: (message) => log?.debug(message),
        onTargetCompleted: (sessionId) => {
            const record = context.sessions.get(sessionId);
            if (!record)
                return;
            void Promise.resolve()
                .then(() => autoDrainV4QueueIfReady(record))
                .catch((error: unknown) => {
                context.logger?.warn("v4 auto-drain reevaluation after target completion failed", { error: error instanceof Error ? error.message : String(error), sessionId, });
            });
        },
        resumePersistedSession: async (sessionId, resumeThoughtLevel, workspace?: LCodeWorkspaceRef) => {
            const persisted = await context.deps.sessionStore?.getSession(sessionId as SessionId);
            if (!persisted) {
                context.logger?.warn("LCode Protocol v4 cold resume has no persisted session", {
                    activeSessionCount: context.sessions.size,
                    event: "lcode_protocol.v4.resume_persisted_missing",
                    module: "bootstrap.lcode_protocol",
                    sessionId,
                });
                return { status: "notFound" };
            }
            const activated = await activateSessionForResume(context, {
                sessionId,
                ...(workspace ? { workspace } : {}),
                ...(resumeThoughtLevel ? { thoughtLevel: resumeThoughtLevel } : {}),
            }, { reusePersistedMessages: true });
            return { status: "resumed", persistedMessages: activated.persistedMessages, };
        },
        emitWireFrame: (wire) => context.notify({ method: V4_NOTIFICATIONS.conversationFrame, params: wire, }),
        emitLocalTtftFacts: (facts) => context.notify({ method: V4_NOTIFICATIONS.localTtftFacts, params: facts }),
        emitConversationTelemetryFact: (fact) => context.notify({ method: V4_NOTIFICATIONS.conversationTelemetryFact, params: fact, }),
        emitCuaPermissionObservation: (observation) => context.notify({ method: V4_NOTIFICATIONS.cuaPermissionObservation, params: observation, }),
        ...createV4SessionIndexHost(context),
        executeCommand: (envelope, admission) => nativeExecutor.supports(envelope.type)
            ? nativeExecutor.execute(envelope, admission)
            : Promise.reject(new V4CommandNotImplementedError(envelope.type)),
        admitCommandInput: async (envelope, admission) => {
            if (envelope.sessionId &&
                (isConversationInputAdmissionCommand(envelope.type) ||
                    envelope.type === "resumeGoal" ||
                    envelope.type === "sendQueuedNow" ||
                    envelope.type === "forkAssistant" ||
                    envelope.type === "forkSession" ||
                    envelope.type === "createSelectionSideSession")) {
                const taskType = context.sessions.get(envelope.sessionId)?.taskType ??
                    (await context.deps.sessionStore?.getSession(envelope.sessionId as SessionId))?.taskType;
                if (taskType === "subagent_child") {
                    throw Object.assign(new Error("Subagent sessions are read-only"), { reasonCode: "guard.subagentReadOnly", });
                }
            }
            if (!isConversationInputAdmissionCommand(envelope.type))
                return null;
            if (!envelope.sessionId)
                return null;
            return (await coreHost.admitInputCommand?.(envelope, envelope.sessionId, admission)) ?? null;
        },
        cancelCommandInput: async (envelope, queueItemId, reason) => {
            if (!envelope.sessionId)
                return;
            await coreHost.cancelInputCommand?.(envelope.sessionId, queueItemId, reason);
        },
        terminateTurnForProjectionFault: (sessionId, reasonCode) => {
            const record = context.sessions.get(sessionId);
            const controller = record?.activeAbortController;
            if (!controller || controller.signal.aborted)
                return;
            controller.abort(createExternalTurnFaultError(reasonCode));
        },
        lookupTranscriptCommand: (key) => key.sessionId === null
            ? lookupGlobalCreateSessionCommand(context.deps.sessionStore, key.commandId)
            : persistentCommands.lookup("transcript", key),
        lookupTimelineCommand: (key) => persistentCommands.lookup("timeline", key),
        lookupChildCommand: (key) => persistentCommands.lookup("child", key),
        lookupDiscardedCommand: (key) => persistentCommands.lookup("discarded", key),
        invalidatePersistentCommandFacts: (sessionId) => persistentCommands.invalidate(sessionId),
        ...createV4ReadHost(context),
        ...createV4HydrationHost(context, log),
        onError: (scope, error, errorContext) => context.logger?.warn("LCode Protocol v4 gateway error", {
            ...errorContext,
            error: error instanceof Error ? error.message : String(error),
            event: "lcode_protocol.v4.gateway_error",
            module: "bootstrap.lcode_protocol",
            scope,
        }),
    });
}
