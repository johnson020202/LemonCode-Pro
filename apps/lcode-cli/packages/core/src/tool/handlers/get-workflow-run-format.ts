import { GetWorkflowRunOutputSchema, type GetWorkflowRunOutput, type ModelMessageContent } from "@lcode/contracts";
import { formatWorkflowProviderStopError } from "../../runtime-task/notification.js";
import { formatPublishedArtifactLine } from "../executor/workflow-published-artifacts.js";
import { formatWorkflowRunHealthBlock, formatWorkflowRunLogTailBlock, formatWorkflowRunPhasesBlock, formatWorkflowRunSubagentsBlock } from "./get-workflow-run-format-roster.js";
import { escapeWorkflowRunText, formatRelativeAge, formatWorkflowRunInstant, formatWorkflowRunTimestamp, workflowRunAttribute } from "./workflow-run-introspection.js";
const TERMINAL_STATUSES: ReadonlySet<string> = new Set(["completed", "errored", "stopped"]);
const PENDING_QUESTIONS_UNKNOWN = "Unknown: pending questions are tracked only by the process that owns the run, and this session does not. Resuming the run will re-ask any question its subagent still needs answered.";
const PENDING_QUESTIONS_INSTRUCTION = "Each of these subagents is parked waiting for an answer and nothing times out on its behalf. Answer one with ResolveWorkflowQuestion using the ID in brackets. The rest of the run keeps running meanwhile.";
export function formatGetWorkflowRunModelContent(output: unknown): ModelMessageContent {
    const parsed = GetWorkflowRunOutputSchema.safeParse(output);
    if (!parsed.success)
        return "GetWorkflowRun returned an invalid result.";
    const run = parsed.data;
    const terminal = TERMINAL_STATUSES.has(run.status);
    const blocks = [
        `<summary>${escapeWorkflowRunText(run.summary)}</summary>`,
        ...identityBlocks(run),
        ...pendingQuestionBlocks(run),
        formatWorkflowRunHealthBlock(run, terminal),
        ...optionalBlock(formatWorkflowRunPhasesBlock(run, terminal)),
        formatWorkflowRunSubagentsBlock(run),
        formatWorkflowRunLogTailBlock(run),
        usageBlock(run),
        ...outcomeBlocks(run),
        ...routingBlocks(run),
    ];
    return blocks.join("\n\n");
}
function optionalBlock(block: string | undefined): string[] {
    return block === undefined ? [] : [block];
}
function identityBlocks(run: GetWorkflowRunOutput): string[] {
    const blocks = [
        `<run_id>${escapeWorkflowRunText(run.runId)}</run_id>`,
        `<label ${workflowRunAttribute("source", run.labelSource)}>${escapeWorkflowRunText(run.label)}</label>`,
        `<status>${escapeWorkflowRunText(run.status)}</status>`,
        ...(run.stopReason === undefined
            ? []
            : [`<stop_reason>${escapeWorkflowRunText(run.stopReason)}</stop_reason>`]),
        ...(run.resumedFrom === undefined
            ? []
            : [`<resumed_from>${escapeWorkflowRunText(run.resumedFrom)}</resumed_from>`]),
        ...(run.maxConcurrency === undefined
            ? []
            : [`<max_concurrency>${run.maxConcurrency}</max_concurrency>`]),
        ...(run.subagentModel === undefined
            ? []
            : [`<subagent_model>${escapeWorkflowRunText(run.subagentModel)}</subagent_model>`]),
        ...(run.supersededBy === undefined
            ? []
            : [`<superseded_by>${escapeWorkflowRunText(run.supersededBy)}</superseded_by>`]),
        `<owned_by_this_session>${run.ownedByThisSession}</owned_by_this_session>`,
    ];
    if (run.possiblyInterrupted) {
        blocks.push("<possibly_interrupted>true \u2014 this session cannot confirm the run is still alive</possibly_interrupted>");
    }
    blocks.push(`<created_at>${formatWorkflowRunInstant(run.generatedAt, run.createdAt)}</created_at>`);
    blocks.push(`<updated_at>${formatWorkflowRunInstant(run.generatedAt, run.updatedAt)}</updated_at>`);
    return blocks;
}
function pendingQuestionBlocks(run: GetWorkflowRunOutput): string[] {
    if (!run.health.pendingQuestionsKnown) {
        return [`<pending_questions>${PENDING_QUESTIONS_UNKNOWN}</pending_questions>`];
    }
    const questions = run.pendingQuestions ?? [];
    if (questions.length === 0)
        return [];
    const rendered = questions.map((question) => {
        const who = question.actorName ?? question.actor;
        const age = formatRelativeAge(run.generatedAt, question.askedAt);
        const asked = age === undefined
            ? `asked at ${formatWorkflowRunTimestamp(question.askedAt)}`
            : `asked ${age}`;
        const lines = [ `[${escapeWorkflowRunText(question.qid)}] ${escapeWorkflowRunText(who)} ${asked}`, escapeWorkflowRunText(question.question), ];
        if (question.context !== undefined)
            lines.push(`context: ${escapeWorkflowRunText(question.context)}`);
        return lines.join("\n");
    });
    return [ `<pending_questions>\n${rendered.join("\n\n")}\n\n${PENDING_QUESTIONS_INSTRUCTION}\n</pending_questions>`, ];
}
function usageBlock(run: GetWorkflowRunOutput): string {
    const usage = [
        `spent_tokens=${run.usage.spentTokens}`,
        `nodes_observed=${run.usage.nodesObserved}`,
        `nodes_running=${run.usage.nodesRunning}`,
        `nodes_completed=${run.usage.nodesCompleted}`,
        `nodes_failed=${run.usage.nodesFailed}`,
    ].join(" ");
    return `<usage>${usage}</usage>`;
}
function outcomeBlocks(run: GetWorkflowRunOutput): string[] {
    const blocks: string[] = [];
    if (run.result !== undefined) {
        blocks.push(`<result>\n${run.result}\n</result>`);
    }
    if (run.error !== undefined) {
        const body = run.error.providerStop === undefined
            ? escapeWorkflowRunText(run.error.message)
            : `\n${formatWorkflowProviderStopError(run.error, run.runId)}\n`;
        blocks.push(`<error ${workflowRunAttribute("code", run.error.code)}>${body}</error>`);
    }
    if (run.artifacts !== undefined && run.artifacts.length > 0) {
        const lines = run.artifacts.map((artifact) => escapeWorkflowRunText(formatPublishedArtifactLine(artifact)));
        blocks.push(`<artifacts count="${run.artifacts.length}">\n${lines.join("\n")}\n</artifacts>`);
    }
    return blocks;
}
function routingBlocks(run: GetWorkflowRunOutput): string[] {
    const blocks: string[] = [];
    if (run.stopReason === "superseded") {
        const successor = run.supersededBy === undefined
            ? "its successor"
            : `run ${escapeWorkflowRunText(run.supersededBy)}`;
        blocks.push(`<superseded>This run was stopped by an AmendWorkflow and superseded by ${successor}, which owns its unfinished work. Do not resume it (ResumeWorkflowRun will refuse) and do not amend it again; read or amend ${successor} instead.</superseded>`);
        return blocks;
    }
    if (isWorkflowRunResumableOutput(run))
        blocks.push(formatResumableHint(run));
    blocks.push(formatAmendableHint(run));
    return blocks;
}
function formatResumableHint(run: GetWorkflowRunOutput): string {
    const reasonSentence = run.stopReason === "user"
        ? " This run was stopped on purpose by the user: resume it only when the user asks."
        : run.stopReason === "model"
            ? " You stopped this run yourself with TaskStop: resume it unchanged only if that is what the user wants. If you stopped it to fix the script, do not wait \u2014 amend it now, see <amendable>."
            : run.stopReason === "provider"
                ? " A provider-side error stopped it: resolve the cause named in <error> with the user before resuming, or it will stop again the same way."
                : "";
    return `<resumable>This run can be continued with ResumeWorkflowRun — it will resume under the same run ID, replaying finished steps and re-dispatching the unfinished ones.${reasonSentence} The script must be byte-for-byte the one this run was started with; to change it, see <amendable>.</resumable>`;
}
function formatAmendableHint(run: GetWorkflowRunOutput): string {
    const scriptSentence = run.scriptPath === undefined
        ? ""
        : ` Its script is at ${escapeWorkflowRunText(run.scriptPath)}: use compact \`edits\` when the exact old fragment is known; otherwise edit that file and pass \`path: "${escapeWorkflowRunText(run.scriptPath)}"\`. Do not resend the whole script.`;
    if (run.status === "running" && run.health.stalledSince === undefined) {
        return `<amendable>AmendWorkflow with run_id "${escapeWorkflowRunText(run.runId)}" supersedes this run with a revised script and imports its finished work as cache.${scriptSentence}</amendable>`;
    }
    const tail = run.status === "errored"
        ? "This is the highest-value case for it: the script itself failed, so fix the script and re-run \u2014 every step that already succeeded is imported instead of being paid for a second time. Do NOT rewrite from scratch."
        : run.status === "completed"
            ? "Use it to extend or refine a finished workflow \u2014 added steps run live, unchanged ones cost nothing."
            : run.status === "stopped"
                ? "Use it when the script or a setting needs to change; use ResumeWorkflowRun to continue it unchanged. A run stopped because its script was wrong is amended now, not after the user asks: the cache holds everything that settled before the stop, and waiting buys nothing."
                : "It is still running: if the script is visibly wrong, amend it now \u2014 AmendWorkflow stops this run, imports everything that settled so far, and starts the revision in one call. Do not TaskStop it first and do not wait for it to finish.";
    const body = [
        `This run can be superseded by a revised script: call AmendWorkflow with \`run_id: "${escapeWorkflowRunText(run.runId)}"\` and your new script.`,
        "That mints a NEW run and imports this one's finished work as a warm cache \u2014 matched per named subagent along its conversation prefix \u2014 so steps you did not change settle from cache at zero tokens and only the revised part runs live.",
        "To change only its settings (max_concurrency, subagent_model, name), omit `script`, `path` and `edits`: the new run keeps this run's script.",
        tail,
    ].join(" ");
    return `<amendable>${body}${scriptSentence}</amendable>`;
}
function isWorkflowRunResumableOutput(run: GetWorkflowRunOutput): boolean {
    return run.status === "stopped";
}
