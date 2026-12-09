import type { GetWorkflowRunOutput, GetWorkflowRunPhase, GetWorkflowRunSubagent } from "@lcode/contracts";
import { escapeWorkflowRunText, formatRelativeAge, formatWorkflowRunCount, formatWorkflowRunDuration } from "./workflow-run-introspection.js";
const COLUMN_GAP = "  ";
const MAX_COLUMN_WIDTH = 24;
const TASK_LINE_INDENT = "  ";
function padColumn(value: string, width: number): string {
    return value.length >= width ? value : value + " ".repeat(width - value.length);
}
function columnWidth(values: readonly string[]): number {
    return Math.min(MAX_COLUMN_WIDTH, values.reduce((widest, value) => Math.max(widest, value.length), 0));
}
function joinCells(cells: readonly string[]): string {
    return cells
        .filter((cell) => cell.length > 0)
        .join(COLUMN_GAP)
        .trimEnd();
}
export function formatWorkflowRunHealthBlock(run: GetWorkflowRunOutput, terminal: boolean): string {
    const now = run.generatedAt;
    const health = run.health;
    const cells: string[] = [];
    const lastProgress = formatRelativeAge(now, health.lastProgressAt);
    if (lastProgress !== undefined)
        cells.push(`last_progress=${lastProgress}`);
    if (health.concurrency !== undefined) {
        const { effective, cap, reason, since } = health.concurrency;
        const sinceAge = formatRelativeAge(now, since);
        const why = [ reason === undefined ? "" : escapeWorkflowRunText(reason), sinceAge === undefined ? "" : `since ${sinceAge}`, ]
            .filter((part) => part.length > 0)
            .join(" ");
        cells.push(`concurrency=${effective}/${cap}${why.length === 0 ? "" : ` (${why})`}`);
    }
    if (!terminal) {
        const stalledAge = formatRelativeAge(now, health.stalledSince);
        cells.push(`stalled=${stalledAge === undefined ? "no" : `since ${stalledAge}`}`);
    }
    cells.push(`consecutive_failures=${health.consecutiveFailures}`);
    cells.push(`cached_steps=${health.cachedSteps}`);
    const leftover = terminal ? health.leftoverRunning : undefined;
    const note = leftover === undefined || leftover === 0
        ? ""
        : `\nThe ${leftover} "running" step${leftover === 1 ? "" : "s"} below ${leftover === 1 ? "is a leftover" : "are leftovers"} of the exited process, not live work.`;
    return `<health>${joinCells(cells)}${note}</health>`;
}
export function formatWorkflowRunPhasesBlock(run: GetWorkflowRunOutput, terminal: boolean): string | undefined {
    const phases = run.phases;
    if (phases === undefined || phases.length === 0)
        return undefined;
    const names = phases.map((phase) => escapeWorkflowRunText(phase.name));
    const nameWidth = columnWidth(names);
    const stateWidth = columnWidth(phases.map((phase) => phase.state));
    const lines = phases.map((phase, index) => joinCells([
        `${index + 1}. ${padColumn(names[index]!, nameWidth)}`,
        padColumn(phase.state, stateWidth),
        phaseRoundsCell(phase),
        phaseCountsCell(phase, terminal),
        phaseDurationCell(phase, run.generatedAt, terminal),
    ]));
    return `<phases>\n${lines.join("\n")}\n</phases>`;
}
function phaseRoundsCell(phase: GetWorkflowRunPhase): string {
    if (phase.rounds === 0)
        return "";
    return `${phase.rounds} round${phase.rounds === 1 ? "" : "s"}`;
}
function phaseCountsCell(phase: GetWorkflowRunPhase, terminal: boolean): string {
    if (phase.nodesRunning > 0) {
        return `${phase.nodesSettled} settled, ${phase.nodesRunning} ${terminal ? "unfinished" : "running"}`;
    }
    if (phase.nodesSettled === 0)
        return "";
    return `${phase.nodesSettled} step${phase.nodesSettled === 1 ? "" : "s"} settled`;
}
function phaseDurationCell(phase: GetWorkflowRunPhase, now: number, terminal: boolean): string {
    if (phase.enteredAt === undefined)
        return "";
    if (phase.exitedAt !== undefined)
        return formatWorkflowRunDuration(phase.exitedAt - phase.enteredAt);
    return terminal ? "" : `${formatWorkflowRunDuration(now - phase.enteredAt)} so far`;
}
export function formatWorkflowRunSubagentsBlock(run: GetWorkflowRunOutput): string {
    if (run.subagents.length === 0)
        return "<subagents>No subagents created yet.</subagents>";
    const askedAtByQid = new Map<string, number>();
    for (const question of run.pendingQuestions ?? [])
        askedAtByQid.set(question.qid, question.askedAt);
    const names = run.subagents.map((subagent) => subagent.name === undefined ? "" : escapeWorkflowRunText(subagent.name));
    const addresses = run.subagents.map((subagent) => `${escapeWorkflowRunText(subagent.siteId)}@${subagent.ordinal}`);
    const nameWidth = columnWidth(names);
    const addressWidth = columnWidth(addresses);
    const stateWidth = columnWidth(run.subagents.map((subagent) => subagent.state));
    const lines: string[] = [];
    run.subagents.forEach((subagent, index) => {
        lines.push(joinCells([
            padColumn(names[index]!, nameWidth),
            padColumn(addresses[index]!, addressWidth),
            padColumn(subagent.state, stateWidth),
            subagent.phaseName === undefined
                ? ""
                : `phase ${escapeWorkflowRunText(subagent.phaseName)}`,
            subagentActivityCell(subagent, run.generatedAt, askedAtByQid),
            subagent.tokens > 0 ? `${formatWorkflowRunCount(subagent.tokens)} tokens` : "",
        ]));
        const head = subagent.currentAsk?.instructionsHead;
        if (head !== undefined && head.length > 0) {
            lines.push(`${TASK_LINE_INDENT}task: ${escapeWorkflowRunText(head)}`);
        }
    });
    const truncated = run.subagentsTruncated === true
        ? `\nOnly the first ${run.subagents.length} subagents are listed; this run has more.`
        : "";
    return `<subagents>\n${lines.join("\n")}${truncated}\n</subagents>`;
}
function subagentActivityCell(subagent: GetWorkflowRunSubagent, now: number, askedAtByQid: ReadonlyMap<string, number>): string {
    const parts: string[] = [];
    if (subagent.state === "parked" && subagent.parkedOn !== undefined) {
        const waited = formatRelativeAge(now, askedAtByQid.get(subagent.parkedOn));
        const forHow = waited === undefined ? "" : ` for ${waited.replace(/ ago$/u, "")}`;
        parts.push(`on question ${escapeWorkflowRunText(subagent.parkedOn)}${forHow}`);
    }
    else if (subagent.state === "waiting") {
        parts.push(waitCell(subagent, now));
    }
    else if (subagent.state === "unfinished" && subagent.currentAsk !== undefined) {
        const phase = subagent.currentAsk.phase;
        const state = phase === "queued" ? "queued" : phase === "paused" ? "paused" : "unfinished";
        parts.push(`${askAddress(subagent.currentAsk)} was ${state} when the run stopped`);
    }
    if (subagent.currentAsk !== undefined) {
        parts.push(executingCell(subagent, now));
    }
    else {
        parts.push(settledCell(subagent));
    }
    const delivered = formatRelativeAge(now, subagent.lastDeliveredAt);
    if (delivered !== undefined)
        parts.push(`last observed delivery ${delivered}`);
    return parts.filter(Boolean).join(", ");
}
function askAddress(ask: NonNullable<GetWorkflowRunSubagent["currentAsk"]>): string {
    const step = ask.actorSeq === undefined ? "" : ` (step ${ask.actorSeq + 1})`;
    return `${escapeWorkflowRunText(ask.siteId)}@${ask.ordinal}${step}`;
}
function executingCell(subagent: GetWorkflowRunSubagent, now: number): string {
    const ask = subagent.currentAsk!;
    const parts = [askAddress(ask)];
    const onStep = formatRelativeAge(now, ask.startedAt);
    if (onStep !== undefined && subagent.state === "executing") {
        parts.push(`${onStep.replace(/ ago$/u, "")} on this step`);
    }
    if (ask.turn !== undefined)
        parts.push(`turn ${ask.turn}`);
    const activity = ask.activity;
    if (activity !== undefined) {
        if (subagent.state === "executing") {
            const label = activity.kind === "model" ? "model request in progress; no visible output" :
                activity.kind === "tool" ? `tool ${escapeWorkflowRunText(activity.toolName ?? "unknown")}` :
                    activity.kind === "unknown" ? "current activity unknown" : `${activity.kind} output observed`;
            parts.push(label);
        }
        else if (subagent.state === "waiting" && ask.phase === "waiting" && activity.kind === "tool") {
            parts.push(`concurrent tool ${escapeWorkflowRunText(activity.toolName ?? "unknown")}`);
        }
        parts.push(`${activity.requestsCompleted} successful requests`);
        const age = formatRelativeAge(now, activity.observedAt);
        if (age !== undefined)
            parts.push(`last observed activity ${age}`);
        const successful = formatRelativeAge(now, activity.lastRequestCompletedAt);
        if (successful !== undefined)
            parts.push(`last successful request ${successful}`);
    }
    const toolCalls = activity?.toolCalls ?? ask.toolCalls;
    if (toolCalls !== undefined)
        parts.push(`${toolCalls} tool call${toolCalls === 1 ? "" : "s"}`);
    if (ask.lastTool !== undefined) {
        const target = ask.lastTool.target === undefined ? "" : ` ${escapeWorkflowRunText(ask.lastTool.target)}`;
        const age = formatRelativeAge(now, ask.lastTool.at);
        parts.push(`last ${escapeWorkflowRunText(ask.lastTool.name)}${target}${age === undefined ? "" : ` ${age}`}`);
    }
    return parts.join(", ");
}
function waitCell(subagent: GetWorkflowRunSubagent, now: number): string {
    const ask = subagent.currentAsk;
    if (ask?.phase === "paused")
        return "task paused";
    if (ask?.phase === "dispatched")
        return "dispatched; model execution not yet observed";
    if (ask?.phase === "queued") {
        const queue = ask.queue;
        if (queue === undefined)
            return "queued; admission reason unknown";
        const age = formatRelativeAge(now, queue.since);
        const duration = age === undefined ? "" : ` for ${age.replace(/ ago$/u, "")}`;
        if (queue.cause === "run-capacity")
            return `waiting for run capacity${duration}`;
        const prior = queue.blockedBy === undefined ? "" :
            ` ${escapeWorkflowRunText(queue.blockedBy.siteId)}@${queue.blockedBy.ordinal}`;
        return `waiting for this actor's earlier ask${prior}${duration}`;
    }
    const wait = subagent.wait;
    if (wait === undefined)
        return "current activity unknown";
    const waited = formatRelativeAge(now, wait.since);
    const forHow = waited === undefined ? "" : ` for ${waited.replace(/ ago$/u, "")}`;
    if (wait.cause === "slot")
        return `waiting for a slot${forHow}`;
    const after = wait.reason === undefined ? "" : ` after ${escapeWorkflowRunText(wait.reason)}`;
    const delay = wait.nextRetryAt === undefined ? wait.retryAfterMs : Math.max(0, wait.nextRetryAt - now);
    const retry = delay === undefined ? "" : `, retry in ${formatWorkflowRunDuration(delay)}`;
    const attempt = wait.attempt === undefined ? "" : `, retry ${Math.max(1, wait.attempt - 1)}`;
    return `backoff${after}${forHow}${attempt}${retry}`;
}
function settledCell(subagent: GetWorkflowRunSubagent): string {
    if (subagent.stepsSettled === 0 && subagent.stepsFailed === 0)
        return "";
    const failed = subagent.stepsFailed > 0 ? `, ${subagent.stepsFailed} failed` : "";
    return `${subagent.stepsSettled} step${subagent.stepsSettled === 1 ? "" : "s"}${failed}`;
}
export function formatWorkflowRunLogTailBlock(run: GetWorkflowRunOutput): string {
    if (run.logTail.length === 0)
        return "<log_tail>No log() narration recorded yet.</log_tail>";
    const lines = run.logTail.map((entry) => {
        const age = formatRelativeAge(run.generatedAt, entry.at);
        return joinCells([`[${entry.sequence}]`, age ?? "", escapeWorkflowRunText(entry.message)]);
    });
    return `<log_tail>\n${lines.join("\n")}\n</log_tail>`;
}
