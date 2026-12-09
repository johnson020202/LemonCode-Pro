import { AMEND_WORKFLOW_SOURCE_ERROR, AmendWorkflowInputSchema, type AmendWorkflowInput, type AmendWorkflowScriptEdit, type DynamicWorkflowRunPort } from "@lcode/contracts";
import type { ToolHandlerFailure } from "../types.js";
import { readWorkflowScriptFile } from "./workflow-path-source.js";
export const AMEND_WORKFLOW_ERROR_CODE = {
  AMEND_UNAVAILABLE: 21,
  MISSING_BOUNDARIES: 22,
  SUBAGENT_MODEL: 23,
  SCRIPT_UNCHANGED: 24,
  SCRIPT_FILE: 25,
  SCRIPT_UNAVAILABLE: 26,
  SCRIPT_EDIT: 27,
} as const;
const AMEND_WORKFLOW_INPUT_FAILURE_CODE = 400;
export function validateAmendWorkflowSource(input: unknown): { result: true } | ToolHandlerFailure {
  const parsed = AmendWorkflowInputSchema.safeParse(input);
  if (!parsed.success) return { result: true };
  const sourceCount = [parsed.data.script, parsed.data.path, parsed.data.edits].filter(
    (source) => source !== undefined,
  ).length;
  if (sourceCount > 1) {
    return { result: false, errorCode: AMEND_WORKFLOW_INPUT_FAILURE_CODE, message: AMEND_WORKFLOW_SOURCE_ERROR, };
  }
  return { result: true };
}
export function scriptUnavailableFailure(
  runId: string,
  cause: "record" | "host",
): ToolHandlerFailure {
  const why =
    cause === "record"
      ? `run ${runId} has no stored script to keep (it predates script persistence)`
      : `this host cannot read run ${runId}'s stored script`;
  return {
    result: false,
    errorCode: AMEND_WORKFLOW_ERROR_CODE.SCRIPT_UNAVAILABLE,
    message: `workflow_amend_script_unavailable: ${why}, so the script cannot be inherited or patched here — pass the whole script as \`script\`, or its file as \`path\`. Nothing was stopped or created.`,
  };
}
type AmendScriptResolution =
  | { result: true; fields: { script: string; path?: string; script_line_offset?: number }; described?: string; inherited: boolean; }
  | ToolHandlerFailure;
export async function resolveAmendScript(options: { model: AmendWorkflowInput; cwd: string; port: DynamicWorkflowRunPort | undefined; predecessorScriptPath: string | undefined; }): Promise<AmendScriptResolution> {
  const { model, cwd, port } = options;
  if (model.path !== undefined) {
    const read = await readWorkflowScriptFile({ cwd, inputPath: model.path });
    if (!read.ok) {
      return {
        result: false,
        errorCode: AMEND_WORKFLOW_ERROR_CODE.SCRIPT_FILE,
        message: `workflow_script_file_unreadable: ${read.message} Nothing was stopped or created.`,
      };
    }
    return {
      result: true,
      inherited: false,
      described: read.file.described,
      fields: {
        script: read.file.script,
        path: read.file.path,
        ...(read.file.bodyLineOffset === 0 ? {} : { script_line_offset: read.file.bodyLineOffset }),
      },
    };
  }
  if (model.script !== undefined) {
    return { result: true, inherited: false, fields: { script: model.script } };
  }
  if (model.edits !== undefined) {
    if (port === undefined || typeof port.getScript !== "function") {
      return scriptUnavailableFailure(model.run_id, "host");
    }
    const stored = await port.getScript(model.run_id);
    if (stored === undefined || stored.length === 0) {
      return scriptUnavailableFailure(model.run_id, "record");
    }
    const edited = applyWorkflowScriptEdits(stored, model.edits);
    if (!edited.result) return scriptEditFailure(edited);
    return { result: true, inherited: false, fields: { script: edited.script } };
  }
  if (port === undefined || typeof port.getScript !== "function") {
    return scriptUnavailableFailure(model.run_id, "host");
  }
  const stored = await port.getScript(model.run_id);
  if (stored === undefined || stored.length === 0) {
    return scriptUnavailableFailure(model.run_id, "record");
  }
  const kept = await resolveKeptScriptFile({ cwd, scriptPath: options.predecessorScriptPath, script: stored, });
  return {
    result: true,
    inherited: true,
    ...(kept === undefined ? {} : { described: kept.described }),
    fields: {
      script: stored,
      ...(kept === undefined
        ? {}
        : { path: kept.path, ...(kept.lineOffset === 0 ? {} : { script_line_offset: kept.lineOffset }), }),
    },
  };
}
export type ApplyWorkflowScriptEditsResult =
  | { result: true; script: string }
  | { result: false; reason: "missing"; editIndex: number }
  | { result: false; reason: "ambiguous"; editIndex: number; matchCount: number }
  | { result: false; reason: "unchanged" };
export function applyWorkflowScriptEdits(
  script: string,
  edits: readonly AmendWorkflowScriptEdit[],
): ApplyWorkflowScriptEditsResult {
  let candidate = script;
  for (const [editIndex, edit] of edits.entries()) {
    const matchCount = countOverlappingMatches(candidate, edit.find);
    if (matchCount === 0) return { result: false, reason: "missing", editIndex };
    if (matchCount > 1) {
      return { result: false, reason: "ambiguous", editIndex, matchCount };
    }
    candidate = candidate.replace(edit.find, edit.replace);
  }
  return candidate === script
    ? { result: false, reason: "unchanged" }
    : { result: true, script: candidate };
}
function countOverlappingMatches(value: string, fragment: string): number {
  if (fragment.length === 0) return 0;
  let count = 0;
  let from = 0;
  while (from <= value.length - fragment.length) {
    const index = value.indexOf(fragment, from);
    if (index < 0) break;
    count += 1;
    from = index + 1;
  }
  return count;
}
function scriptEditFailure(
  failure: Exclude<ApplyWorkflowScriptEditsResult, { result: true }>,
): ToolHandlerFailure {
  if (failure.reason === "unchanged") {
    return {
      result: false,
      errorCode: AMEND_WORKFLOW_ERROR_CODE.SCRIPT_UNCHANGED,
      message:
        "workflow_script_unchanged: the ordered `edits` produce the predecessor's original script, so the amendment would repeat that run exactly. Change the edit batch or omit it for a settings-only amendment. Nothing was stopped or created.",
    };
  }
  const position = failure.editIndex + 1;
  if (failure.reason === "missing") {
    return {
      result: false,
      errorCode: AMEND_WORKFLOW_ERROR_CODE.SCRIPT_EDIT,
      message: `workflow_script_edit_missing: edit ${position}'s \`find\` fragment does not occur in the predecessor script. Read the current draft and provide a larger exact fragment, or edit the file and use \`path\`. No edits were applied; nothing was stopped or created.`,
    };
  }
  return {
    result: false,
    errorCode: AMEND_WORKFLOW_ERROR_CODE.SCRIPT_EDIT,
    message: `workflow_script_edit_ambiguous: edit ${position}'s \`find\` fragment occurs ${failure.matchCount} times in the predecessor script. Include enough surrounding text to make it unique, or edit the file and use \`path\`. No edits were applied; nothing was stopped or created.`,
  };
}
export async function resolveKeptScriptFile(options: { cwd: string; scriptPath: string | undefined; script: string; }): Promise<{ path: string; described: string; lineOffset: number } | undefined> {
  if (options.scriptPath === undefined) return undefined;
  const read = await readWorkflowScriptFile({ cwd: options.cwd, inputPath: options.scriptPath });
  if (!read.ok || read.file.script !== options.script) return undefined;
  return { path: read.file.path, described: read.file.described, lineOffset: read.file.bodyLineOffset, };
}
export async function refuseUnchangedScript(options: { port: DynamicWorkflowRunPort; model: AmendWorkflowInput; resolvedScript: string; described: string | undefined; }): Promise<ToolHandlerFailure | undefined> {
  const { port, model, resolvedScript, described } = options;
  if (model.path === undefined) return undefined;
  if (model.max_concurrency !== undefined || model.subagent_model !== undefined) return undefined;
  if (typeof port.getScript !== "function") return undefined;
  const previous = await port.getScript(model.run_id);
  if (previous === undefined || previous !== resolvedScript) return undefined;
  return {
    result: false,
    errorCode: AMEND_WORKFLOW_ERROR_CODE.SCRIPT_UNCHANGED,
    message: `workflow_script_unchanged: ${described ?? model.path} is byte-for-byte the script run ${model.run_id} was started with, so amending it would repeat that run exactly. Edit the file first, then call AmendWorkflow again with the same \`path\`; to change only the settings, pass them and omit \`path\`; to continue a stopped run under the same script, use ResumeWorkflowRun. Nothing was stopped or created.`,
  };
}
