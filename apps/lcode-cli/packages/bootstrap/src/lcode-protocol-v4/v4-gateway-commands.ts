import { localTtftNow } from "@lcode/shared/lcode-protocol-v4";
import type { CommandAck, CommandsQueryResult, ConversationInputIntent } from "@lcode/shared/lcode-protocol-v4";
import { PROTOCOL_V4_LIMITS, commandsQueryParamsSchema, commandsQueryResultSchema, parseCommandEnvelope } from "@lcode/shared/lcode-protocol-v4";
import { ConversationTopicPublisher } from "./conversation-topic-publisher.js";
import { type V4GatewayState } from "./v4-gateway-state.js";
import { V4CommandNoopError, V4CommandNotImplementedError } from "./v4-gateway-errors.js";
import { ensurePublisher } from "./v4-gateway-publishers.js";
export async function handleCommand(gateway: Pick<V4GatewayState, "createLogEpoch" | "host" | "inbox" | "localTtft" | "now" | "publishers" | "readyFlights">, rawParams: unknown): Promise<CommandAck> {
    let ttftCapacityRejected = false;
    const ttftCommand = typeof rawParams === "object" && rawParams !== null && "ttft" in rawParams
        ? parseCommandEnvelope(rawParams)
        : undefined;
    if (ttftCommand?.ok && ttftCommand.envelope.ttft) {
        const sessionId = ttftCommand.envelope.sessionId;
        const control = sessionId
            ? gateway.publishers.get(sessionId)?.getSnapshot().control
            : undefined;
        ttftCapacityRejected = !gateway.localTtft.receive(ttftCommand.envelope, control?.canStop === true);
    }
    if (gateway.readyFlights.size > 0) {
        const parsed = parseCommandEnvelope(rawParams);
        const sessionId = parsed.ok ? parsed.envelope.sessionId : null;
        const ready = sessionId === null ? undefined : gateway.readyFlights.get(sessionId);
        if (ready)
            await ready;
    }
    const outcome = await gateway.inbox.handle(rawParams);
    if (outcome.kind === "ack")
        return { ...outcome.ack, ...(ttftCapacityRejected ? { ttftExcluded: "capacity" as const } : {}), };
    gateway.localTtft.admitted(outcome.envelope.commandId);
    let durableInputIntent: ConversationInputIntent | null = null;
    let settledAck: CommandAck | null = null;
    type CommandFinal = Parameters<typeof outcome.settle>[0];
    const reportError = (scope: string, error: unknown): void => {
        try {
            gateway.host.onError?.(scope, error);
        }
        catch {
        }
    };
    const settleOnce = (final: CommandFinal): CommandAck => {
        if (settledAck)
            return settledAck;
        const ack = { ...outcome.ack, ...final, ...(ttftCapacityRejected ? { ttftExcluded: "capacity" as const } : {}), };
        outcome.settle(final);
        settledAck = ack;
        return ack;
    };
    const cancelDurableInput = async (reason: string): Promise<void> => {
        if (!durableInputIntent)
            return;
        try {
            await gateway.host.cancelCommandInput?.(outcome.envelope, outcome.queueItemId, reason);
        }
        catch (cancelError) {
            reportError("v4.command.input.cancel", cancelError);
        }
    };
    const releaseDurableInput = (final: Pick<CommandAck, "status" | "reasonCode" | "message" | "result">) => {
        if (!durableInputIntent || outcome.envelope.sessionId === null)
            return;
        try {
            gateway.inbox.releaseLiveInput({ sessionId: outcome.envelope.sessionId, commandId: durableInputIntent.sourceCommandId, }, { ...outcome.ack, ...final });
        }
        catch (releaseError) {
            reportError("v4.command.input.release", releaseError);
        }
    };
    try {
        const admission = { admissionSeq: outcome.admissionSeq, admittedAt: outcome.admittedAt, queueItemId: outcome.queueItemId, };
        const admissionPublisher = outcome.envelope.type === "createSession"
            ? new ConversationTopicPublisher(`pending-${outcome.envelope.commandId}`, "admission", { now: gateway.now, })
            : outcome.envelope.sessionId === null
                ? null
                : ensurePublisher(gateway, outcome.envelope.sessionId);
        const admissionProjectionBytes = admissionPublisher?.measureInputAdmissionProjectionBytes(outcome.envelope, admission);
        if (admissionProjectionBytes !== null &&
            admissionProjectionBytes !== undefined &&
            admissionProjectionBytes > PROTOCOL_V4_LIMITS.logicalFrameAssemblyMaxBytes) {
            return settleOnce({
                status: "failed",
                reasonCode: "proto.payloadTooLarge",
                message: `conversation projection would exceed ${PROTOCOL_V4_LIMITS.logicalFrameAssemblyMaxBytes} bytes`,
            });
        }
        durableInputIntent =
            (await gateway.host.admitCommandInput?.(outcome.envelope, admission)) ?? null;
        if (durableInputIntent && outcome.envelope.sessionId !== null) {
            gateway.inbox.pinLiveInput(outcome.envelope.sessionId, durableInputIntent);
        }
        const result = await gateway.host.executeCommand(outcome.envelope, admission);
        const telemetrySessionId = result?.type === "createSession" || result?.type === "createSelectionSideSession"
            ? result.sessionId
            : outcome.envelope.sessionId;
        const memoryEnabled = telemetrySessionId
            ? gateway.host.getSessionMemoryEnabled?.(telemetrySessionId)
            : undefined;
        const final = {
            status: "accepted" as const,
            ...(result ? { result } : {}),
            ...(memoryEnabled !== undefined ? { memoryEnabled } : {}),
        };
        return settleOnce(final);
    }
    catch (error) {
        if (error instanceof V4CommandNoopError) {
            await cancelDurableInput(error.reasonCode);
            const final = { status: "noop" as const, reasonCode: error.reasonCode, };
            releaseDurableInput(final);
            return settleOnce(final);
        }
        reportError("v4.command.execute", error);
        const domainReasonCode = typeof (error as { reasonCode?: unknown; } | null)?.reasonCode === "string"
            ? String((error as { reasonCode: string; }).reasonCode)
            : null;
        const final = {
            status: "failed" as const,
            reasonCode: error instanceof V4CommandNotImplementedError
                ? "fault.command.notImplemented"
                : (domainReasonCode ?? "fault.command.executionFailed"),
            message: error instanceof Error ? error.message : String(error),
        };
        await cancelDurableInput(final.reasonCode);
        releaseDurableInput(final);
        return settleOnce(final);
    }
    finally {
        if (!settledAck) {
            const final = {
                status: "failed" as const,
                reasonCode: "fault.command.executionFailed",
                message: "command admission terminated before a durable final was recorded",
            };
            releaseDurableInput(final);
            settleOnce(final);
        }
    }
}
export async function queryCommands(gateway: Pick<V4GatewayState, "inbox" | "localTtft" | "readyFlights">, rawParams: unknown): Promise<CommandsQueryResult> {
    const receivedAt = localTtftNow();
    const params = commandsQueryParamsSchema.parse(rawParams);
    if (params.clock)
        return {
            results: params.commands.map((key) => ({ key, result: "unknown" as const })),
            clock: { instanceId: gateway.localTtft.instanceId, receivedAt, sentAt: localTtftNow() },
        };
    await Promise.all(params.commands.map((key) => {
        const ready = key.sessionId === null ? undefined : gateway.readyFlights.get(key.sessionId);
        return ready;
    }));
    return commandsQueryResultSchema.parse({ results: await gateway.inbox.query(params.commands), });
}
