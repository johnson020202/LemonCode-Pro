import { raceClientRequestWithV4Interaction } from "./interaction-response-race.js";
import { ASK_USER_QUESTION_TOOL_NAME, AskUserQuestionInputSchema, EXIT_PLAN_MODE_TOOL_NAME, type PermissionBrokerPort, type PermissionBrokerRequest, type PermissionBrokerRequestOptions, type PermissionBrokerResult } from "@lcode/contracts";
import { lcodePermissionResponseSchema, lcodeProtocolMethods, lcodeUserInputResponseSchema } from "@lcode/shared";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
import { buildProtocolPermissionOptions, toLegacyPermissionOptionsPolicy, PERMISSION_DENIED_BY_USER_CONTENT } from "./permission-options.js";
import { v4AnswerToPermissionResponse } from "./interaction-permission-response.js";
import { createInteractionRegistrationOptions, readPersistedAutoResolution } from "./interaction-registration.js";
import { mapAskUserQuestion, v4AnswerToUserInputResponse, userInputResponseToBrokerResult, createExitPlanModeApprovalQuestion, v4AnswerToPlanApprovalResponse, planApprovalResponseToBrokerResult } from "./interaction-user-input-response.js";
const INTERACTION_REQUEST_REANNOUNCE_INTERVAL_MS = 1000;
export function createProtocolInteractionBroker(context: LCodeProtocolAgentServerContext): PermissionBrokerPort {
    return {
        requestPermission(request, options) {
            if (request.toolName === ASK_USER_QUESTION_TOOL_NAME) {
                return requestUserInput(context, request, options);
            }
            if (request.toolName === EXIT_PLAN_MODE_TOOL_NAME) {
                return requestExitPlanModeApproval(context, request, options);
            }
            return requestPermission(context, request, options);
        },
    };
}
async function requestPermission(context: LCodeProtocolAgentServerContext, request: PermissionBrokerRequest, options?: PermissionBrokerRequestOptions): Promise<PermissionBrokerResult> {
    const permissionOptions = buildProtocolPermissionOptions(request);
    const legacyPermissionOptions = buildProtocolPermissionOptions({ ...request, optionsPolicy: toLegacyPermissionOptionsPolicy(request.optionsPolicy), });
    const response = await raceClientRequestWithV4Interaction(context, request.requestId, options?.signal, (signal) => context.requestClient(lcodeProtocolMethods.interactionRequestPermission, {
        input: request.input,
        reason: request.reason,
        requestId: request.requestId,
        riskLevel: request.riskLevel,
        sessionId: request.sessionId,
        ...(request.origin ? { origin: request.origin } : {}),
        options: legacyPermissionOptions,
        toolCallId: request.toolCallId,
        toolName: request.toolName,
        turnId: request.turnId,
    }, lcodePermissionResponseSchema, withInteractionRequestRecovery(options, signal)), (answer) => {
        const response = v4AnswerToPermissionResponse(answer, permissionOptions, request.toolName);
        return response.decision === "deny" && answer.freeText?.trim()
            ? { ...response, preserveReasonFormatting: true }
            : response;
    }, {
        ...createInteractionRegistrationOptions(request, "other"),
        ...(!request.origin &&
            !request.optionsPolicy &&
            options?.claimResponse &&
            context.deps?.sessionStore?.commitPermissionFullAccess
            ? {
                fullAccess: async () => {
                    if (!options.claimResponse!())
                        throw new Error("Permission response already settled");
                    options.signal?.throwIfAborted();
                    const record = context.sessions.get(String(request.sessionId));
                    if (!record)
                        throw new Error("Permission session unavailable");
                    const eventId = await record.app.runtime.grantPermissionFullAccess(request.requestId, options.signal);
                    await context.v4Gateway?.waitForPermissionGrantCommit(String(request.sessionId), eventId);
                },
            }
            : {}),
    });
    return {
        ...response,
        ...(response.decision === "deny" && !response.reason?.trim()
            ? { reason: PERMISSION_DENIED_BY_USER_CONTENT }
            : {}),
        resolvedAt: new Date(),
    };
}
async function requestUserInput(context: LCodeProtocolAgentServerContext, request: PermissionBrokerRequest, options?: PermissionBrokerRequestOptions): Promise<PermissionBrokerResult> {
    const parsed = AskUserQuestionInputSchema.safeParse(request.input);
    if (!parsed.success) {
        return {
            decision: "deny",
            reason: `Invalid AskUserQuestion input: ${parsed.error.issues[0]?.message ?? "schema validation failed"}`,
            resolvedAt: new Date(),
        };
    }
    const initialAutoResolution = await readPersistedAutoResolution(context, request);
    const response = await raceClientRequestWithV4Interaction(context, request.requestId, options?.signal, (signal) => context.requestClient(lcodeProtocolMethods.interactionRequestUserInput, {
        input: request.input,
        prompt: request.reason,
        questions: parsed.data.questions.map(mapAskUserQuestion),
        requestId: request.requestId,
        schema: { toolName: request.toolName },
        sessionId: request.sessionId,
        ...(request.origin ? { origin: request.origin } : {}),
        toolCallId: request.toolCallId,
        toolName: request.toolName,
        turnId: request.turnId,
    }, lcodeUserInputResponseSchema, withInteractionRequestRecovery(options, signal)), (answer) => v4AnswerToUserInputResponse(answer), createInteractionRegistrationOptions(request, "askUserQuestion", context, initialAutoResolution));
    return userInputResponseToBrokerResult(request, response);
}
async function requestExitPlanModeApproval(context: LCodeProtocolAgentServerContext, request: PermissionBrokerRequest, options?: PermissionBrokerRequestOptions): Promise<PermissionBrokerResult> {
    const response = await raceClientRequestWithV4Interaction(context, request.requestId, options?.signal, (signal) => context.requestClient(lcodeProtocolMethods.interactionRequestUserInput, {
        input: request.input,
        prompt: request.reason,
        questions: [createExitPlanModeApprovalQuestion()],
        requestId: request.requestId,
        schema: { interaction: "plan_approval", toolName: request.toolName },
        sessionId: request.sessionId,
        ...(request.origin ? { origin: request.origin } : {}),
        toolCallId: request.toolCallId,
        toolName: request.toolName,
        turnId: request.turnId,
    }, lcodeUserInputResponseSchema, withInteractionRequestRecovery(options, signal)), (answer) => v4AnswerToPlanApprovalResponse(answer), createInteractionRegistrationOptions(request, "other"));
    return planApprovalResponseToBrokerResult(response);
}
function withInteractionRequestRecovery(options: PermissionBrokerRequestOptions | undefined, signal: AbortSignal): PermissionBrokerRequestOptions & { reannounceIntervalMs: number; } {
    return { ...options, signal, reannounceIntervalMs: INTERACTION_REQUEST_REANNOUNCE_INTERVAL_MS, };
}
