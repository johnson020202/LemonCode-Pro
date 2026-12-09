import { CREATE_WORKFLOW_ARGS_WITHOUT_PATH_ERROR, CREATE_WORKFLOW_SOURCE_ERROR, CreateWorkflowInputSchema, type CreateWorkflowInput, type ModelCatalogPort, type SavedWorkflowArgsDeclaration, type SavedWorkflowScope } from "@lcode/contracts";
import type { ToolHandlerFailure, ToolInputResolutionResult } from "../types.js";
import { resolveModelReference } from "./model-reference.js";
import { listSavedWorkflows, resolveSavedWorkflow, validateWorkflowArgs } from "./saved-workflows/index.js";
import { writeWorkflowDraft } from "./workflow-drafts.js";
import { readWorkflowScriptFile } from "./workflow-path-source.js";
import { stripWorkflowAdvice, withWorkflowAdvice } from "./workflow-script-advice.js";
const CREATE_WORKFLOW_FAILURE_CODE = 400;
function failure(message: string): ToolHandlerFailure {
    return { result: false, errorCode: CREATE_WORKFLOW_FAILURE_CODE, message };
}
export function validateCreateWorkflowSource(input: unknown): { result: true; } | ToolHandlerFailure {
    const parsed = CreateWorkflowInputSchema.safeParse(input);
    if (!parsed.success)
        return { result: true };
    const sources = [parsed.data.script, parsed.data.saved, parsed.data.path].filter((source) => source !== undefined);
    if (sources.length !== 1)
        return failure(CREATE_WORKFLOW_SOURCE_ERROR);
    if (parsed.data.args !== undefined && parsed.data.path === undefined) {
        return failure(CREATE_WORKFLOW_ARGS_WITHOUT_PATH_ERROR);
    }
    return { result: true };
}
export function clampWorkflowMaxConcurrency(value: number, ceiling: number | undefined): number {
    const atLeastOne = Math.max(1, value);
    return ceiling === undefined ? atLeastOne : Math.min(atLeastOne, Math.max(1, ceiling));
}
type SubagentModelResolution = { result: true; canonical?: string; } | ToolHandlerFailure;
function resolveCreateSubagentModel(requested: string | undefined, catalog: ModelCatalogPort | undefined): SubagentModelResolution {
    if (requested === undefined)
        return { result: true };
    if (catalog === undefined)
        return failure(SUBAGENT_MODEL_UNAVAILABLE);
    const resolution = resolveModelReference(requested, catalog.listModels());
    if (!resolution.ok)
        return failure(resolution.message);
    return { result: true, canonical: resolution.canonical };
}
export const SUBAGENT_MODEL_UNAVAILABLE = "This host cannot choose a subagent model; omit subagent_model.";
export async function resolveCreateWorkflowInput(input: unknown, cwd: string, ceiling?: number, catalog?: ModelCatalogPort): Promise<ToolInputResolutionResult> {
    return withWorkflowAdvice(await resolveCreateWorkflowSource(stripWorkflowAdvice(input), cwd, ceiling, catalog));
}
async function resolveCreateWorkflowSource(input: unknown, cwd: string, ceiling?: number, catalog?: ModelCatalogPort): Promise<ToolInputResolutionResult> {
    const parsed = CreateWorkflowInputSchema.safeParse(input);
    if (!parsed.success)
        return { result: true, input };
    const model: CreateWorkflowInput = parsed.data;
    const requested = model.max_concurrency;
    const subagentModel = resolveCreateSubagentModel(model.subagent_model, catalog);
    if (!subagentModel.result)
        return subagentModel;
    const subagentModelField = subagentModel.canonical === undefined ? {} : { subagent_model: subagentModel.canonical };
    const clampedField = requested === undefined
        ? {}
        : { max_concurrency: clampWorkflowMaxConcurrency(requested, ceiling) };
    if (model.path !== undefined) {
        return resolvePathSource(model, model.path, cwd, { ...clampedField, ...subagentModelField, });
    }
    if (model.saved === undefined) {
        const clamped = requested === undefined ? undefined : clampWorkflowMaxConcurrency(requested, ceiling);
        const rawSubagentModel = (input as { subagent_model?: unknown; } | null)?.subagent_model;
        if (clamped === requested && subagentModel.canonical === rawSubagentModel) {
            return { result: true, input };
        }
        return {
            result: true,
            input: { ...model, ...(clamped === undefined ? {} : { max_concurrency: clamped }), ...subagentModelField, } satisfies CreateWorkflowInput,
        };
    }
    const found = resolveSavedWorkflow({ cwd, name: model.saved.name, scope: model.saved.scope });
    if (!found.ok)
        return describeResolveFailure(model.saved.name, found, cwd, model.saved.scope);
    const validated = validateWorkflowArgs(found.meta.args, model.saved.args);
    if (!validated.ok) {
        return failure([
            `The arguments for saved workflow '${model.saved.name}' are not valid:`,
            ...validated.errors.map((error) => `- ${error}`),
            "",
            describeArgsDeclaration(`'${found.name}'`, found.meta.args),
        ].join("\n"));
    }
    const draft = await writeWorkflowDraft({ cwd, name: model.name ?? found.name, source: found.source, });
    return {
        result: true,
        input: {
            name: model.name ?? found.name,
            script: found.script,
            saved: {
                name: found.name,
                args: validated.args,
                path: found.path,
                scope: found.scope,
                ...(draft === undefined ? {} : { draft: draft.path }),
            },
            ...(found.bodyLineOffset === 0 ? {} : { script_line_offset: found.bodyLineOffset }),
            ...(requested === undefined
                ? {}
                : { max_concurrency: clampWorkflowMaxConcurrency(requested, ceiling) }),
            ...subagentModelField,
        } satisfies CreateWorkflowInput,
    };
}
async function resolvePathSource(model: CreateWorkflowInput, inputPath: string, cwd: string, extraFields: { max_concurrency?: number; subagent_model?: string; }): Promise<ToolInputResolutionResult> {
    const read = await readWorkflowScriptFile({ cwd, inputPath });
    if (!read.ok)
        return failure(read.message);
    const file = read.file;
    if (file.meta === undefined && model.args !== undefined) {
        return failure(`The workflow script file ${file.described} declares no arguments (it has no \`/* lcode-workflow\` metadata block), so it takes none. Drop \`args\`, or add a block declaring them.`);
    }
    const validated = validateWorkflowArgs(file.meta?.args, model.args);
    if (!validated.ok) {
        return failure([
            `The arguments for the workflow script file ${file.described} are not valid:`,
            ...validated.errors.map((error) => `- ${error}`),
            "",
            describeArgsDeclaration(file.described, file.meta?.args),
        ].join("\n"));
    }
    return {
        result: true,
        input: {
            ...(model.name === undefined ? {} : { name: model.name }),
            script: file.script,
            path: file.path,
            ...(Object.keys(validated.args).length === 0 ? {} : { args: validated.args }),
            ...(file.bodyLineOffset === 0 ? {} : { script_line_offset: file.bodyLineOffset }),
            ...extraFields,
        } satisfies CreateWorkflowInput,
    };
}
function describeResolveFailure(name: string, found: Exclude<ReturnType<typeof resolveSavedWorkflow>, { ok: true; }>, cwd: string, scope: SavedWorkflowScope | undefined): ToolHandlerFailure {
    if (found.reason === "invalid_name") {
        return failure(`'${name}' is not a usable workflow name: ${found.detail}`);
    }
    if (found.reason === "parse_error") {
        return failure([
            `The saved workflow '${name}' at ${found.path} could not be read: ${found.detail}`,
            "",
            "Its metadata block is malformed \u2014 most likely hand-edited. Fix the file, or save the workflow again.",
        ].join("\n"));
    }
    if (found.reason === "read_error") {
        return failure(`The saved workflow '${name}' at ${found.path} could not be read: ${found.detail}`);
    }
    const headline = scope === undefined
        ? `No saved workflow named '${name}' in this project or globally.`
        : `No ${scope} workflow named '${name}'.`;
    return failure(`${headline}\n\n${describeAvailableWorkflows(cwd)}`);
}
function describeAvailableWorkflows(cwd: string): string {
    const project = listSavedWorkflows({ cwd, scope: "project" }).entries;
    const global = listSavedWorkflows({ cwd, scope: "global" }).entries;
    const tagged = [ ...project.map((entry) => `${entry.name} (project)`), ...global.map((entry) => `${entry.name} (global)`), ];
    if (tagged.length === 0) {
        return "There are no saved workflows yet, in this project or globally. Use SaveWorkflow to create one, or pass an inline `script` instead.";
    }
    return `Available saved workflows: ${tagged.join(", ")}. Use ListSavedWorkflows for their descriptions.`;
}
function describeArgsDeclaration(label: string, args: SavedWorkflowArgsDeclaration | undefined): string {
    const declared = Object.entries(args ?? {});
    if (declared.length === 0)
        return `${label} declares no arguments.`;
    return [
        `${label} declares:`,
        ...declared.map(([key, spec]) => {
            const notes = [
                spec.type,
                spec.required === true ? "required" : "optional",
                spec.default === undefined ? undefined : `default ${JSON.stringify(spec.default)}`,
            ].filter((note) => note !== undefined);
            return `- ${key} (${notes.join(", ")})${spec.description === undefined ? "" : `: ${spec.description}`}`;
        }),
    ].join("\n");
}
