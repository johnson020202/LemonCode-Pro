import type { ProductProjectionState } from "./product-projection-state.js";
import { type ConversationSnapshot, type ConversationDelta, type HookExecutionProjection, executionFailoverStateSchema, executionFailoverEligibleBackgroundWorkIdsSchema, type SessionControl, type GoalState, type StatePatch } from "@lcode/shared/lcode-protocol-v4";
import type { SessionEvent, ExecutionFailoverChangedPayload } from "@lcode/contracts";
import { ms } from "./product-projection-rows.js";
import { computeAvailability, computeInputRouting } from "./projection-state.js";
type SeedSharedContextImportHost = Pick<ProductProjectionState, "snapshot">;
type SessionResumedHost = Pick<ProductProjectionState, "snapshot" | "pendingSessionHookInvocations" | "executionFailoverRevision" | "executionFailoverEpochStartSequence">;
type SessionCreatedHost = Pick<ProductProjectionState, "contextWindowState">;
type SessionModeChangedHost = Pick<ProductProjectionState, "snapshot" | "configModeTouchedByEvent">;
type ExecutionFailoverChangedHost = Pick<ProductProjectionState, "executionFailoverRevision" | "executionFailoverEpochStartSequence">;
export function seedSharedContextImport(host: SeedSharedContextImportHost, source: ConversationSnapshot["sharedContextImport"] | null | undefined): void {
    const title = source?.title.trim();
    if (!title)
        return;
    if (host.snapshot.sharedContextImport?.title === title &&
        (source as { contextId?: string; }).contextId ===
            (host.snapshot.sharedContextImport as { contextId?: string; }).contextId &&
        (source as { status?: string; }).status ===
            (host.snapshot.sharedContextImport as { status?: string; }).status) {
        return;
    }
    host.snapshot = { ...host.snapshot, sharedContextImport: { ...source, title, }, };
}
export function onSessionResumed(host: SessionResumedHost, event: SessionEvent): ConversationDelta[] {
    const endedAt = ms(event);
    const deltas: ConversationDelta[] = [];
    host.executionFailoverRevision = 0;
    host.executionFailoverEpochStartSequence = event.sequenceNumber;
    host.pendingSessionHookInvocations.clear();
    for (const row of host.snapshot.rows.window) {
        if (row.kind !== "hookInvocation" || row.state !== "running")
            continue;
        const executions = row.executions.map((execution): HookExecutionProjection => execution.state === "running"
            ? {
                ...execution,
                state: "failed",
                outcome: "cancelled",
                endedAt,
                durationMs: Math.max(0, endedAt - execution.startedAt),
            }
            : execution);
        deltas.push({
            op: "row.upserted",
            row: {
                ...row,
                state: "failed",
                executions,
                endedAt,
                durationMs: Math.max(0, endedAt - row.startedAt),
            },
        });
    }
    const pendingInteractions = host.snapshot.pendingInteractions.filter((interaction) => interaction.payload.kind !== "workspaceHookReview");
    if (pendingInteractions.length !== host.snapshot.pendingInteractions.length) {
        deltas.push({ op: "state.updated", patch: { pendingInteractions } });
    }
    if (host.snapshot.workspaceHookAdmission !== null) {
        deltas.push({ op: "state.updated", patch: { workspaceHookAdmission: null } });
    }
    if (host.snapshot.executionFailover !== null ||
        host.snapshot.executionFailoverEligibleBackgroundWorkIds === undefined ||
        host.snapshot.executionFailoverEligibleBackgroundWorkIds.length > 0) {
        deltas.push({
            op: "state.updated",
            patch: { executionFailover: null, executionFailoverEligibleBackgroundWorkIds: [], },
        });
    }
    return deltas;
}
export function onSessionCreated(host: SessionCreatedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as { contextWindow?: number; };
    host.contextWindowState.maxTokens = payload.contextWindow ?? null;
    return [];
}
export function onSessionTitleUpdated(host: SeedSharedContextImportHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as { title?: string; source?: string; };
    const title = payload.title ?? "";
    const source: "default" | "generated" | "custom" = payload.source === "custom" ? "custom" : payload.source === "default" ? "default" : "generated";
    const prev = host.snapshot.meta;
    if (prev.titleSource === "custom" && source === "generated")
        return [];
    if (prev.title === title && prev.titleSource === source)
        return [];
    return [ { op: "state.updated", patch: { meta: { title, titleSource: source } }, }, ];
}
export function onFollowupModeChanged(host: SeedSharedContextImportHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as { mode?: "queue" | "guide"; };
    const mode: "queue" | "guide" = payload.mode === "guide" ? "guide" : "queue";
    if (host.snapshot.config.followupMode === mode)
        return [];
    const nextConfig: ConversationSnapshot["config"] = { ...host.snapshot.config, followupMode: mode, };
    const context = deriveContext(host, {});
    return [
        {
            op: "state.updated",
            patch: {
                config: nextConfig,
                availability: computeAvailability(context),
                inputRouting: computeInputRouting(context, mode),
            },
        },
    ];
}
export function onSessionModeChanged(host: SessionModeChangedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as {
        mode?: string;
        planEnabled?: boolean;
        source?: string;
        toolCallId?: string;
        permissionGrant?: { interactionId: string; queueItemIds: string[]; };
    };
    const mode = typeof payload.mode === "string" ? payload.mode : "";
    if (mode)
        host.configModeTouchedByEvent = true;
    if (!mode)
        return [];
    const planEnabled = payload.planEnabled ?? mode === "plan";
    const planTransition = payload.source === "tool" && payload.toolCallId
        ? { toolCallId: payload.toolCallId, planEnabled }
        : host.snapshot.config.planTransition;
    if (host.snapshot.config.mode === mode &&
        host.snapshot.config.planEnabled === planEnabled &&
        planTransition === host.snapshot.config.planTransition &&
        !payload.permissionGrant)
        return [];
    return [
        {
            op: "state.updated",
            patch: {
                ...(payload.permissionGrant
                    ? queuePatch(host, {
                        ...host.snapshot.queue,
                        items: host.snapshot.queue.items.map((item) => payload.permissionGrant!.queueItemIds.includes(item.queueItemId)
                            ? { ...item, mode: "yolo" as const }
                            : item),
                    })
                    : {}),
                config: {
                    ...host.snapshot.config,
                    mode,
                    planEnabled,
                    planTransition,
                    ...(payload.permissionGrant
                        ? { permissionGrant: { interactionId: payload.permissionGrant.interactionId } }
                        : {}),
                },
            },
        },
    ];
}
export function onExecutionFailoverChanged(host: ExecutionFailoverChangedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as ExecutionFailoverChangedPayload;
    if (event.sequenceNumber <= host.executionFailoverEpochStartSequence ||
        !Number.isInteger(payload.revision) ||
        payload.revision <= host.executionFailoverRevision) {
        return [];
    }
    const parsed = payload.state === null
        ? { success: true as const, data: null }
        : executionFailoverStateSchema.safeParse(payload.state);
    const parsedEligibleBackgroundWorkIds = payload.eligibleBackgroundWorkIds === undefined
        ? { success: true as const, data: undefined }
        : executionFailoverEligibleBackgroundWorkIdsSchema.safeParse(payload.eligibleBackgroundWorkIds);
    if (!parsed.success ||
        !parsedEligibleBackgroundWorkIds.success ||
        (parsed.data !== null &&
            (parsed.data.revision !== payload.revision ||
                !payload.sourceCommandId ||
                parsed.data.sourceCommandId !== payload.sourceCommandId))) {
        return [];
    }
    host.executionFailoverRevision = payload.revision;
    return [
        {
            op: "state.updated",
            patch: {
                executionFailover: parsed.data,
                ...(parsedEligibleBackgroundWorkIds.data === undefined
                    ? {}
                    : { executionFailoverEligibleBackgroundWorkIds: parsedEligibleBackgroundWorkIds.data, }),
            },
        },
    ];
}
export function controlPatch(host: SeedSharedContextImportHost, control: Partial<SessionControl>, goal?: GoalState | null, queue?: ConversationSnapshot["queue"]): StatePatch {
    const next: SessionControl = { ...host.snapshot.control, ...control };
    const nextGoal = goal === undefined ? host.snapshot.goal : goal;
    const nextQueue = queue ?? host.snapshot.queue;
    const context = {
        phase: next.phase,
        goalStatus: nextGoal?.status ?? null,
        compacting: next.activeWorks.some((work) => work.kind === "compact"),
        goalVerifying: next.activeWorks.some((work) => work.kind === "goalVerifier"),
        queueLength: nextQueue.items.length,
        autoDrain: nextQueue.autoDrain,
    };
    return {
        control: next,
        ...(goal === undefined ? {} : { goal }),
        ...(queue === undefined ? {} : { queue }),
        availability: computeAvailability(context),
        inputRouting: computeInputRouting(context, host.snapshot.config.followupMode),
    };
}
export function goalPatch(host: SeedSharedContextImportHost, goal: GoalState | null): StatePatch {
    return { goal, availability: computeAvailability(deriveContext(host, { goal })), };
}
export function queuePatch(host: SeedSharedContextImportHost, queue: ConversationSnapshot["queue"]): StatePatch {
    const context = deriveContext(host, { queue });
    return {
        queue,
        availability: computeAvailability(context),
        inputRouting: computeInputRouting(context, host.snapshot.config.followupMode),
    };
}
function deriveContext(host: SeedSharedContextImportHost, overrides: { goal?: GoalState | null; queue?: ConversationSnapshot["queue"]; }) {
    const goal = overrides.goal === undefined ? host.snapshot.goal : overrides.goal;
    const queue = overrides.queue ?? host.snapshot.queue;
    return {
        phase: host.snapshot.control.phase,
        goalStatus: goal?.status ?? null,
        compacting: host.snapshot.control.activeWorks.some((work) => work.kind === "compact"),
        goalVerifying: host.snapshot.control.activeWorks.some((work) => work.kind === "goalVerifier"),
        queueLength: queue.items.length,
        autoDrain: queue.autoDrain,
    };
}
export function isRunning(host: SeedSharedContextImportHost): boolean {
    const phase = host.snapshot.control.phase;
    return phase === "running" || phase === "prewarming";
}
