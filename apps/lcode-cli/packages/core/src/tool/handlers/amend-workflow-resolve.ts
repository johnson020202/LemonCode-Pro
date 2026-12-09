import { AmendWorkflowInputSchema, type AmendWorkflowInput, type AmendWorkflowPredecessor, type DynamicWorkflowRunSnapshot, type ModelCatalogPort, type ModelSelection } from "@lcode/contracts";
import type { ToolHandlerFailure, ToolInputResolutionContext, ToolInputResolutionResult } from "../types.js";
import { SUBAGENT_MODEL_UNAVAILABLE, clampWorkflowMaxConcurrency } from "./create-workflow-source.js";
import { AMEND_WORKFLOW_ERROR_CODE, refuseUnchangedScript, resolveAmendScript } from "./amend-workflow-source.js";
import { resolveModelReference } from "./model-reference.js";
import { workflowRunNotFoundFailure } from "./workflow-run-introspection.js";
import { stripWorkflowAdvice, withWorkflowAdvice } from "./workflow-script-advice.js";
export { AMEND_WORKFLOW_ERROR_CODE, scriptUnavailableFailure, validateAmendWorkflowSource } from "./amend-workflow-source.js";
export function predecessorNotFoundFailure(runId: string): ToolHandlerFailure {
    const base = workflowRunNotFoundFailure(runId);
    return {
        ...base,
        message: `${base.message} Nothing was stopped or created: \`run_id\` pointed at a run that does not exist — pass an existing run's ID (see ListWorkflowRuns), or start a fresh run with CreateWorkflow.`,
    };
}
export async function resolveAmendWorkflowInput(input: unknown, context: ToolInputResolutionContext): Promise<ToolInputResolutionResult> {
    return withWorkflowAdvice(await resolveAmendWorkflowSource(stripWorkflowAdvice(input), context));
}
async function resolveAmendWorkflowSource(input: unknown, context: ToolInputResolutionContext): Promise<ToolInputResolutionResult> {
    const parsed = AmendWorkflowInputSchema.safeParse(input);
    if (!parsed.success)
        return { result: true, input };
    const cwd = context.workingDirectory ?? ".";
    const port = context.dynamicWorkflowRunPort;
    if (port === undefined) {
        const { predecessor: _forged, max_concurrency: requested, subagent_model: _model, subagent_selection: _selection, actor_model_overrides: _actorOverrides, edits: _edits, script_line_offset: _offset, ...rest } = parsed.data;
        void _forged;
        void _model;
        void _selection;
        void _actorOverrides;
        void _edits;
        void _offset;
        const subagentModel = resolveAmendSubagentModel(parsed.data.subagent_model, undefined, undefined, context.modelCatalogPort);
        if (!subagentModel.result)
            return subagentModel;
        const script = await resolveAmendScript({ model: parsed.data, cwd, port, predecessorScriptPath: undefined, });
        if (!script.result)
            return script;
        return {
            result: true,
            input: {
                ...rest,
                ...script.fields,
                ...(typeof requested === "number" ? { max_concurrency: requested } : {}),
                ...subagentModel.field,
            },
        };
    }
    const snapshot = await port.getTask(parsed.data.run_id);
    if (snapshot === undefined)
        return predecessorNotFoundFailure(parsed.data.run_id);
    const subagentModel = resolveAmendSubagentModel(parsed.data.subagent_model, snapshot.subagentModel, snapshot.subagentSelection, context.modelCatalogPort);
    if (!subagentModel.result)
        return subagentModel;
    const script = await resolveAmendScript({ model: parsed.data, cwd, port, predecessorScriptPath: snapshot.scriptPath, });
    if (!script.result)
        return script;
    const unchanged = await refuseUnchangedScript({ port, model: parsed.data, resolvedScript: script.fields.script, described: script.described, });
    if (unchanged !== undefined)
        return unchanged;
    const { predecessor: _forged, max_concurrency: _tristate, subagent_model: _model, subagent_selection: _selection, actor_model_overrides: _actorOverrides, edits: _edits, script_line_offset: _offset, ...rest } = parsed.data;
    void _forged;
    void _model;
    void _selection;
    void _actorOverrides;
    void _edits;
    void _offset;
    const resolved: AmendWorkflowInput = {
        ...rest,
        ...script.fields,
        ...resolveAmendMaxConcurrency(parsed.data.max_concurrency, snapshot.maxConcurrency, port.concurrencyCeiling?.()),
        ...subagentModel.field,
        ...(snapshot.actorModelOverrides === undefined
            ? {}
            : { actor_model_overrides: snapshot.actorModelOverrides }),
        predecessor: { ...describePredecessor(snapshot, context.sessionId), ...(script.inherited ? { script_inherited: true as const } : {}), },
    };
    return { result: true, input: resolved };
}
function resolveAmendSubagentModel(requested: string | null | undefined, inherited: string | undefined, inheritedSelection: ModelSelection | undefined, catalog: ModelCatalogPort | undefined): { result: true; field: { subagent_model?: string; subagent_selection?: ModelSelection; }; } | ToolHandlerFailure {
    const choice = resolveAmendSubagentModelChoice(requested, inherited, catalog);
    if (choice.ok) {
        const shouldInheritSelection = requested === undefined && choice.canonical !== undefined && inheritedSelection !== undefined;
        return {
            result: true,
            field: {
                ...(choice.canonical === undefined ? {} : { subagent_model: choice.canonical }),
                ...(shouldInheritSelection ? { subagent_selection: inheritedSelection } : {}),
            },
        };
    }
    return subagentModelFailure(choice.inherited
        ? `This amend inherited the predecessor run's subagent model (\`${choice.text}\`), which is no longer usable. ${choice.message}\n\nPass \`subagent_model: null\` to run the revision on the session model instead.`
        : choice.message);
}
export function resolveAmendSubagentModelChoice(requested: string | null | undefined, inherited: string | undefined, catalog: ModelCatalogPort | undefined): { ok: true; canonical?: string; } | { ok: false; inherited: boolean; text: string; message: string; } {
    if (requested === null)
        return { ok: true };
    const text = requested ?? inherited;
    if (text === undefined)
        return { ok: true };
    if (catalog === undefined) {
        return requested === undefined
            ? { ok: true, canonical: text }
            : { ok: false, inherited: false, text, message: SUBAGENT_MODEL_UNAVAILABLE };
    }
    const resolution = resolveModelReference(text, catalog.listModels());
    if (!resolution.ok) {
        return { ok: false, inherited: requested === undefined, text, message: resolution.message };
    }
    return { ok: true, canonical: resolution.canonical };
}
function subagentModelFailure(message: string): ToolHandlerFailure {
    return {
        result: false,
        errorCode: AMEND_WORKFLOW_ERROR_CODE.SUBAGENT_MODEL,
        message: `workflow_subagent_model_unresolved: ${message} Nothing was stopped or created.`,
    };
}
export function resolveAmendMaxConcurrency(requested: number | null | undefined, inherited: number | undefined, ceiling: number | undefined): { max_concurrency?: number; } {
    if (requested === null)
        return {};
    const resolved = requested ?? inherited;
    if (resolved === undefined)
        return {};
    return { max_concurrency: clampWorkflowMaxConcurrency(resolved, ceiling) };
}
function describePredecessor(snapshot: DynamicWorkflowRunSnapshot, sessionId: string | undefined): AmendWorkflowPredecessor {
    const status = snapshot.runStatus ?? "running";
    return {
        ...(snapshot.name === undefined ? {} : { name: snapshot.name }),
        status,
        ...(snapshot.stopReason === undefined ? {} : { stop_reason: snapshot.stopReason }),
        owned_by_this_session: sessionId !== undefined &&
            snapshot.parentSessionId !== undefined &&
            snapshot.parentSessionId === sessionId,
    };
}
