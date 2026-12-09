import { type AskUserQuestion, type PermissionBrokerRequest, type PermissionBrokerResult } from "@lcode/contracts";
import { type LCodeUserInputQuestion, type LCodeUserInputResponse } from "@lcode/shared";
import type { V4InteractionAnswer } from "../lcode-protocol-v4/interaction-registry.js";
import { isRecord } from "./interaction-registration.js";
const EXIT_PLAN_MODE_APPROVAL_QUESTION = "Review this implementation plan.";
const EXIT_PLAN_MODE_APPROVAL_APPROVE = "approve";
export function v4AnswerToUserInputResponse(answer: V4InteractionAnswer): LCodeUserInputResponse {
    if (answer.action) {
        return answer.action === "accept"
            ? { action: "accept", content: answer.content ?? {} }
            : { action: answer.action };
    }
    const text = answer.freeText?.trim();
    if (text) {
        return { action: "accept", content: { answer: text } };
    }
    if (answer.optionId === "allowOnce" || answer.optionId === "allowAlways") {
        return { action: "accept", content: {} };
    }
    return { action: "decline" };
}
export function v4AnswerToPlanApprovalResponse(answer: V4InteractionAnswer): LCodeUserInputResponse {
    if (answer.action) {
        return answer.action === "accept"
            ? { action: "accept", content: answer.content ?? {} }
            : { action: answer.action };
    }
    if (answer.optionId === "allowOnce" || answer.optionId === "allowAlways") {
        return { action: "accept", content: { answer: EXIT_PLAN_MODE_APPROVAL_APPROVE }, };
    }
    const feedback = answer.freeText?.trim();
    if (feedback) {
        return { action: "accept", content: { answer: feedback } };
    }
    return { action: "decline" };
}
export function createExitPlanModeApprovalQuestion(): LCodeUserInputQuestion {
    return {
        header: "Plan",
        options: [
            {
                description: "Exit plan mode and start implementation.",
                label: "Approve",
                value: EXIT_PLAN_MODE_APPROVAL_APPROVE,
            },
        ],
        question: EXIT_PLAN_MODE_APPROVAL_QUESTION,
    };
}
export function mapAskUserQuestion(question: AskUserQuestion): LCodeUserInputQuestion {
    return {
        header: question.header,
        multiSelect: question.multiSelect,
        options: question.options.map((option) => ({ description: option.description, label: option.label, preview: option.preview, value: option.label, })),
        question: question.question,
    };
}
export function userInputResponseToBrokerResult(request: PermissionBrokerRequest, response: LCodeUserInputResponse): PermissionBrokerResult {
    if (response.action !== "accept") {
        return {
            decision: "deny",
            reason: response.reason ??
                (response.action === "cancel"
                    ? "AskUserQuestion was cancelled"
                    : "AskUserQuestion was declined"),
            resolvedAt: new Date(),
        };
    }
    const input = isRecord(request.input) ? request.input : {};
    const content = normalizeAskUserQuestionResponseContent(input, response.content);
    return {
        decision: "modify",
        modifiedInput: { ...input, ...content, },
        reason: response.reason,
        resolvedAt: new Date(),
    };
}
export function planApprovalResponseToBrokerResult(response: LCodeUserInputResponse): PermissionBrokerResult {
    if (response.action !== "accept") {
        return { decision: "deny", reason: response.reason, resolvedAt: new Date(), };
    }
    const answer = normalizePlanApprovalAnswer(response.content);
    if (answer === EXIT_PLAN_MODE_APPROVAL_APPROVE) {
        return { decision: "allow", reason: response.reason, resolvedAt: new Date(), };
    }
    if (!answer) {
        return { decision: "deny", reason: response.reason, resolvedAt: new Date(), };
    }
    return { decision: "deny", reason: answer, reasonSource: "plan_approval_feedback", resolvedAt: new Date(), };
}
function normalizePlanApprovalAnswer(content: Record<string, unknown> | undefined): string | undefined {
    if (!content) {
        return undefined;
    }
    const answers = isRecord(content.answers) ? content.answers : {};
    const answer = normalizeAnswerValue(answers[EXIT_PLAN_MODE_APPROVAL_QUESTION] ?? content.answer_0 ?? content.answer)?.trim();
    return answer && answer.length > 0 ? answer : undefined;
}
function normalizeAskUserQuestionResponseContent(input: Record<string, unknown>, content: Record<string, unknown> | undefined): Record<string, unknown> {
    if (!content) {
        return {};
    }
    const normalized: Record<string, unknown> = {};
    const answers = normalizeAskUserQuestionAnswers(input, content);
    if (answers) {
        normalized.answers = answers;
    }
    const annotations = normalizeAskUserQuestionAnnotations(content.annotations);
    if (annotations) {
        normalized.annotations = annotations;
    }
    return normalized;
}
function normalizeAskUserQuestionAnswers(input: Record<string, unknown>, content: Record<string, unknown>): Record<string, string> | undefined {
    const questionTexts = readAskUserQuestionTexts(input);
    if (questionTexts.length === 0) {
        return undefined;
    }
    const rawAnswers = isRecord(content.answers) ? content.answers : {};
    const answers: Record<string, string> = {};
    questionTexts.forEach((questionText, index) => {
        const rawAnswer = rawAnswers[questionText] ??
            content[`answer_${index}`] ??
            (questionTexts.length === 1 ? content.answer : undefined);
        const answer = normalizeAnswerValue(rawAnswer);
        if (answer !== undefined) {
            answers[questionText] = answer;
        }
    });
    if (isRecord(content.answers) && Object.keys(content.answers).length === 0) {
        return {};
    }
    return Object.keys(answers).length > 0 ? answers : undefined;
}
function readAskUserQuestionTexts(input: Record<string, unknown>): string[] {
    const questions = input.questions;
    if (!Array.isArray(questions)) {
        return [];
    }
    return questions
        .map((question) => isRecord(question) && typeof question.question === "string" ? question.question : undefined)
        .filter((question): question is string => question !== undefined);
}
function normalizeAnswerValue(value: unknown): string | undefined {
    if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : undefined;
    }
    if (Array.isArray(value)) {
        return value
            .map((item) => (typeof item === "string" ? item.trim() : ""))
            .filter((item) => item.length > 0)
            .join(", ");
    }
    return undefined;
}
function normalizeAskUserQuestionAnnotations(value: unknown): Record<string, { preview?: string; notes?: string; }> | undefined {
    if (!isRecord(value)) {
        return undefined;
    }
    const entries = Object.entries(value)
        .map(([question, annotation]) => {
        if (!isRecord(annotation)) {
            return undefined;
        }
        const normalizedAnnotation = {
            ...(typeof annotation.preview === "string" ? { preview: annotation.preview } : {}),
            ...(typeof annotation.notes === "string" ? { notes: annotation.notes } : {}),
        };
        return Object.keys(normalizedAnnotation).length > 0
            ? ([question, normalizedAnnotation] as const)
            : undefined;
    })
        .filter((entry): entry is readonly [
        string,
        { preview?: string; notes?: string; }
    ] => entry !== undefined);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}
