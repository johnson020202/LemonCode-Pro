import { AMEND_WORKFLOW_TOOL_NAME, CREATE_WORKFLOW_TOOL_NAME, type PermissionBrokerResult } from "@lcode/contracts";
import { WORKFLOW_REFINE_PERMISSION_OPTION_ID, type LCodePermissionOption, type LCodePermissionResponse } from "@lcode/shared";
import type { V4InteractionAnswer } from "../lcode-protocol-v4/interaction-registry.js";
import { buildSessionPermissionUpdates, SESSION_ALLOW_PERMISSION_OPTION_KIND, buildPermissionDeniedContent } from "./permission-options.js";
export function v4AnswerToPermissionResponse(answer: V4InteractionAnswer, permissionOptions: LCodePermissionOption[], toolName: string): LCodePermissionResponse & { reasonSource?: PermissionBrokerResult["reasonSource"]; sessionPermissionUpdates?: PermissionBrokerResult["sessionPermissionUpdates"]; } {
    const refineFeedback = answer.freeText?.trim();
    if ((toolName === CREATE_WORKFLOW_TOOL_NAME || toolName === AMEND_WORKFLOW_TOOL_NAME) &&
        answer.optionId === WORKFLOW_REFINE_PERMISSION_OPTION_ID &&
        refineFeedback) {
        return { decision: "deny", reason: refineFeedback, reasonSource: "workflow_refine_feedback", };
    }
    const exact = permissionOptions.find((option) => option.optionId === answer.optionId);
    if (exact) {
        if (exact.kind === "deny") {
            return { decision: "deny", reason: buildPermissionDeniedContent(answer.freeText) };
        }
        if (exact.kind === SESSION_ALLOW_PERMISSION_OPTION_KIND) {
            return withWorkflowModifiedInput(toolName, answer, { ...exact.response, sessionPermissionUpdates: buildSessionPermissionUpdates(toolName), });
        }
        return withWorkflowModifiedInput(toolName, answer, exact.response);
    }
    if (answer.optionId === "allowAlways") {
        const allowAlways = permissionOptions.find((option) => option.kind === "allow_always");
        if (allowAlways) {
            return withWorkflowModifiedInput(toolName, answer, allowAlways.response);
        }
    }
    if (answer.optionId === "allowOnce") {
        return withWorkflowModifiedInput(toolName, answer, { decision: "allow", reason: "Approved once", });
    }
    return { decision: "deny", reason: buildPermissionDeniedContent(answer.freeText) };
}
function withWorkflowModifiedInput(toolName: string, answer: V4InteractionAnswer, response: LCodePermissionResponse & { sessionPermissionUpdates?: PermissionBrokerResult["sessionPermissionUpdates"]; }): LCodePermissionResponse & { sessionPermissionUpdates?: PermissionBrokerResult["sessionPermissionUpdates"]; modifiedInput?: unknown; } {
    const modifiedInput = answer.content?.modifiedInput;
    if (response.decision !== "allow" ||
        (toolName !== CREATE_WORKFLOW_TOOL_NAME && toolName !== AMEND_WORKFLOW_TOOL_NAME) ||
        modifiedInput === undefined) {
        return response;
    }
    return { ...response, decision: "modify", modifiedInput };
}
