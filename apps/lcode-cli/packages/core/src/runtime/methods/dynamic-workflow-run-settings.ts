import { randomUUID } from "node:crypto";
import { AMEND_WORKFLOW_TOOL_NAME, boundWorkflowLaunchMeta, createWorkflowPhaseAlongside, createWorkflowPhaseNames, type DynamicWorkflowRunSnapshot, type DynamicWorkflowActorModelOverride, type TraceContext, type WorkflowSettingsAmendMeta } from "@lcode/contracts";
import { formatModelPickerValue, uuidv7, type ModelSelection } from "@lcode/shared";
import { resolveAmendMaxConcurrency, resolveAmendSubagentModelChoice } from "../../tool/handlers/amend-workflow-resolve.js";
import { resolveKeptScriptFile } from "../../tool/handlers/amend-workflow-source.js";
import { parseWorkflowSubagentModel } from "../../tool/handlers/model-reference.js";
import { boundGraphOfAnalysis, displayOfAnalysis } from "../../tool/handlers/workflow-analysis-display.js";
import { resolveWorkflowDraftName, writeWorkflowDraft } from "../../tool/handlers/workflow-drafts.js";
import { analyzeScript } from "../../tool/handlers/workflow-script-analysis.js";
import type { ExecutableToolCall } from "../../tool/types.js";
import { createRuntimeCommandId } from "../command-queue.js";
import { traceContextToLogContext } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { boundedCompileDiagnostics } from "./dynamic-workflow-run-start.js";
export interface AmendWorkflowRunSettingsInput {
    runId: string;
    subagentModel?: string | null;
    subagentSelection?: ModelSelection | null;
    maxConcurrency?: number | null;
    traceContext?: TraceContext;
}
export type AmendWorkflowRunSettingsRejection = "not_found" | "not_configurable" | "unchanged" | "script_missing" | "model_unavailable" | "compile_failed" | "missing_boundaries" | "start_failed";
export type AmendWorkflowRunSettingsResult = { ok: true; runId: string; toolCallId: string; supersededRunId?: string; } | { ok: false; reason: AmendWorkflowRunSettingsRejection; message?: string; };
interface RunSettings {
    subagentModel?: string;
    subagentSelection?: ModelSelection;
    sessionSelection?: ModelSelection;
    actorModelOverrides?: DynamicWorkflowActorModelOverride[];
    maxConcurrency?: number;
}
export async function amendWorkflowRunSettings(this: AgentRuntimeInternal, input: AmendWorkflowRunSettingsInput): Promise<AmendWorkflowRunSettingsResult> {
    const traceContext = input.traceContext ?? this.rootTraceContext;
    const port = this.dynamicWorkflowRunPort;
    if (port === undefined || typeof port.amend !== "function") {
        return { ok: false, reason: "start_failed", message: "dynamic workflow amend unavailable" };
    }
    const snapshot = await port.getTask(input.runId);
    if (snapshot === undefined || snapshot.parentSessionId !== this.sessionId) {
        return { ok: false, reason: "not_found" };
    }
    if (snapshot.runStatus === "completed" || snapshot.supersededBy !== undefined) {
        return { ok: false, reason: "not_configurable" };
    }
    const script = typeof port.getScript === "function" ? await port.getScript(input.runId) : undefined;
    if (script === undefined || script.length === 0) {
        return { ok: false, reason: "script_missing" };
    }
    const current = runSettingsOfSnapshot(snapshot);
    if (input.subagentModel !== undefined && input.subagentSelection !== undefined) {
        return { ok: false, reason: "model_unavailable", message: "Conflicting model selections" };
    }
    const model = input.subagentSelection === undefined
        ? resolveAmendSubagentModelChoice(input.subagentModel, current.subagentModel, this.modelCatalogPort)
        : { ok: true as const, canonical: current.subagentModel };
    if (!model.ok) {
        return {
            ok: false,
            reason: "model_unavailable",
            ...(this.modelCatalogPort === undefined ? {} : { message: model.message }),
        };
    }
    let selected: ModelSelection | undefined;
    let canonical = model.canonical;
    if (input.subagentSelection !== undefined) {
        selected = input.subagentSelection ?? current.sessionSelection;
        if (selected === undefined || !isAvailableWorkflowSelection(selected, this.modelCatalogPort)) {
            return { ok: false, reason: "model_unavailable" };
        }
        canonical = input.subagentSelection === null ? undefined : formatModelPickerValue(selected);
    }
    else {
        selected =
            input.subagentModel === null
                ? current.sessionSelection
                : input.subagentModel === undefined
                    ? current.subagentSelection
                    : undefined;
    }
    const ceiling = port.concurrencyCeiling?.();
    const bound = resolveAmendMaxConcurrency(input.maxConcurrency, current.maxConcurrency, ceiling);
    const nextBound = bound.max_concurrency === undefined || bound.max_concurrency === ceiling
        ? undefined
        : bound.max_concurrency;
    const next: RunSettings = {
        ...(canonical === undefined ? {} : { subagentModel: canonical }),
        ...(selected === undefined ? {} : { subagentSelection: selected }),
        ...(current.sessionSelection === undefined
            ? {}
            : { sessionSelection: current.sessionSelection }),
        ...(current.actorModelOverrides === undefined
            ? {}
            : { actorModelOverrides: current.actorModelOverrides }),
        ...(nextBound === undefined ? {} : { maxConcurrency: nextBound }),
    };
    const modelChanged = next.subagentModel !== current.subagentModel ||
        JSON.stringify(next.subagentSelection) !== JSON.stringify(current.subagentSelection);
    const boundChanged = next.maxConcurrency !== current.maxConcurrency;
    if (!modelChanged && !boundChanged)
        return { ok: false, reason: "unchanged" };
    const analysis = analyzeScript(script);
    if (!analysis.ok || analysis.diagnostics.length > 0) {
        return {
            ok: false,
            reason: "compile_failed",
            message: boundedCompileDiagnostics(`The stored script of run ${input.runId} has errors:`, analysis.diagnostics),
        };
    }
    const graph = boundGraphOfAnalysis(analysis);
    const keptFile = await resolveKeptScriptFile({ cwd: this.workingDirectory, scriptPath: snapshot.scriptPath, script, });
    const scriptPath = keptFile?.path ??
        (await writeWorkflowDraft({ cwd: this.workingDirectory, name: resolveWorkflowDraftName(snapshot.name, graph), source: script, }))?.path;
    const toolCallId = `settings-${randomUUID()}`;
    const phaseNames = createWorkflowPhaseNames(graph);
    const phaseAlongside = phaseNames === undefined ? undefined : createWorkflowPhaseAlongside(graph);
    const subagentModel = next.subagentModel === undefined
        ? undefined
        : (next.subagentSelection ??
            parseWorkflowSubagentModel(next.subagentModel, this.modelCatalogPort));
    let amended: Awaited<ReturnType<NonNullable<typeof port.amend>>>;
    try {
        amended = await port.amend({
            scriptText: script,
            cwd: this.workingDirectory,
            predecessorRunId: input.runId,
            parentSessionId: this.sessionId,
            toolCallId,
            ...(phaseNames === undefined ? {} : { phaseNames }),
            ...(phaseAlongside === undefined ? {} : { phaseAlongside }),
            ...(next.maxConcurrency === undefined ? {} : { maxConcurrency: next.maxConcurrency }),
            ...(subagentModel === undefined ? {} : { subagentModel }),
            ...(next.sessionSelection === undefined
                ? {}
                : { sessionModelSelection: next.sessionSelection }),
            ...(next.actorModelOverrides === undefined
                ? {}
                : { actorModelOverrides: next.actorModelOverrides }),
            ...(scriptPath === undefined ? {} : { scriptPath }),
            inheritArgs: true,
            trace: traceContext,
        });
    }
    catch (error) {
        return { ok: false, reason: "start_failed", message: error instanceof Error ? error.message : String(error), };
    }
    if (!amended.ok) {
        return { ok: false, reason: amended.reason === "run_not_found" ? "not_found" : "missing_boundaries", };
    }
    const trimmedName = snapshot.name?.trim();
    const name = trimmedName === undefined || trimmedName.length === 0 ? undefined : trimmedName;
    const amend: WorkflowSettingsAmendMeta = {
        predecessorRunId: input.runId,
        ...(modelChanged ? { subagentModel: fromTo(current.subagentModel, next.subagentModel) } : {}),
        ...(modelChanged
            ? { subagentSelection: fromTo(current.subagentSelection, next.subagentSelection) }
            : {}),
        ...(boundChanged
            ? { maxConcurrency: fromTo(current.maxConcurrency, next.maxConcurrency) }
            : {}),
        ...(ceiling === undefined ? {} : { ceiling }),
    };
    try {
        const toolCall: ExecutableToolCall = {
            id: toolCallId,
            name: AMEND_WORKFLOW_TOOL_NAME,
            input: { run_id: input.runId, ...(name === undefined ? {} : { name }) },
        };
        await this.executor.trackExternalBackgroundTask(toolCall, { backgroundTaskId: amended.runId, status: "backgrounded" }, traceContext, undefined);
        enqueueSettingsTurn.call(this, {
            text: buildSettingsMessageText({
                ...(name === undefined ? {} : { name }),
                previous: input.runId,
                runId: amended.runId,
                superseded: amended.supersededRunId !== undefined,
                amend,
            }),
            meta: boundWorkflowLaunchMeta({
                runId: amended.runId,
                toolCallId,
                ...(name === undefined ? {} : { name }),
                ...(() => {
                    const display = displayOfAnalysis(analysis);
                    return display?.kind === "create_workflow" ? { display } : {};
                })(),
                amend,
            }),
            titleInput: name ?? input.runId,
            traceContext,
        });
    }
    catch (error) {
        this.logger?.error("Workflow settings amended but post-amend bookkeeping failed", error instanceof Error ? error : new Error(String(error)), {
            ...traceContextToLogContext(traceContext),
            event: "dynamic_workflow.settings.post_amend_failed",
            module: "core.runtime",
            runId: amended.runId,
            toolCallId,
        });
    }
    return {
        ok: true,
        runId: amended.runId,
        toolCallId,
        ...(amended.supersededRunId === undefined ? {} : { supersededRunId: amended.supersededRunId }),
    };
}
function enqueueSettingsTurn(this: AgentRuntimeInternal, turn: { text: string; meta: ReturnType<typeof boundWorkflowLaunchMeta>; titleInput: string; traceContext: TraceContext; }): void {
    this.enqueueRuntimeCommand({
        branchGeneration: this.branchGeneration,
        createdAt: new Date(),
        id: createRuntimeCommandId(),
        inputId: uuidv7(),
        mode: "control-only-turn",
        priority: "next",
        text: turn.text,
        titleInput: turn.titleInput,
        traceContext: turn.traceContext,
        workflowLaunch: turn.meta,
    });
}
function fromTo<T>(from: T | undefined, to: T | undefined): { from?: T; to?: T; } {
    return { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) };
}
function buildSettingsMessageText(input: { name?: string; previous: string; runId: string; superseded: boolean; amend: WorkflowSettingsAmendMeta; }): string {
    const changes: string[] = [];
    const model = input.amend.subagentModel;
    if (model !== undefined) {
        changes.push(model.to === undefined
            ? "its subagents are back on the session model"
            : `its subagents now run on ${model.to} with ${JSON.stringify(input.amend.subagentSelection?.to?.options ?? {})}`);
    }
    const bound = input.amend.maxConcurrency;
    if (bound !== undefined) {
        changes.push(bound.to === undefined
            ? "the limit on subagents at once is removed"
            : `at most ${bound.to} of them run at once`);
    }
    const relation = input.superseded ? "supersedes" : "takes over from";
    return [
        `Changed the settings of workflow run ${input.previous}${input.name === undefined ? "" : ` ("${input.name}")`} from the GUI: ${changes.join("; ")}.`,
        `The same script continues as run ${input.runId}, which ${relation} run ${input.previous} and imports everything run ${input.previous} finished as cache.`,
        "Progress and results arrive as background notifications; do not amend, resume or restart it.",
    ].join(" ");
}
function runSettingsOfSnapshot(snapshot: DynamicWorkflowRunSnapshot): RunSettings {
    return {
        ...(snapshot.subagentModel === undefined ? {} : { subagentModel: snapshot.subagentModel }),
        ...(snapshot.subagentSelection === undefined
            ? {}
            : { subagentSelection: snapshot.subagentSelection }),
        ...(snapshot.sessionSelection === undefined
            ? {}
            : { sessionSelection: snapshot.sessionSelection }),
        ...(snapshot.actorModelOverrides === undefined
            ? {}
            : { actorModelOverrides: snapshot.actorModelOverrides }),
        ...(snapshot.maxConcurrency === undefined ? {} : { maxConcurrency: snapshot.maxConcurrency }),
    };
}
function isAvailableWorkflowSelection(selection: ModelSelection, catalog: AgentRuntimeInternal["modelCatalogPort"]): boolean {
    const entry = catalog
        ?.listModels()
        .find((candidate) => candidate.providerId === selection.providerId &&
        candidate.modelId === selection.modelId &&
        candidate.disabledReason === undefined);
    if (entry === undefined)
        return false;
    const level = selection.options?.reasoningLevel;
    const speed = selection.options?.speed;
    return ((level === undefined || entry.reasoningLevels.includes(level)) &&
        (speed === undefined ||
            (entry.speeds ?? (entry.defaultSpeed ? [entry.defaultSpeed] : [])).includes(speed)));
}
