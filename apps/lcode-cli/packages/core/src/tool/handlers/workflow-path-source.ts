import { readFile } from "node:fs/promises";
import path from "node:path";
import type { SavedWorkflowMeta } from "@lcode/contracts";
import { SAVED_WORKFLOW_SENTINEL, parseSavedWorkflow } from "./saved-workflows/index.js";
import { describeWorkflowScriptPath } from "./workflow-script-path.js";
interface WorkflowScriptFile {
  path: string;
  described: string;
  source: string;
  script: string;
  meta?: SavedWorkflowMeta;
  bodyLineOffset: number;
}
type WorkflowScriptFileResult = | { ok: true; file: WorkflowScriptFile } | { ok: false; message: string };
function resolveWorkflowScriptFilePath(cwd: string, inputPath: string): string {
  return path.isAbsolute(inputPath) ? path.normalize(inputPath) : path.resolve(cwd, inputPath);
}
export async function readWorkflowScriptFile(options: { cwd: string; inputPath: string; parseFrontmatter?: boolean; }): Promise<WorkflowScriptFileResult> {
  const absolute = resolveWorkflowScriptFilePath(options.cwd, options.inputPath);
  const described = describeWorkflowScriptPath(absolute, options.cwd);
  let source: string;
  try {
    source = await readFile(absolute, "utf8");
  } catch (error) {
    return {
      ok: false,
      message: `The workflow script file ${described} could not be read: ${describeError(error)}. Pass \`path\` for a file that exists, or submit the script inline.`,
    };
  }
  const base = { path: absolute, described, source };
  if (options.parseFrontmatter === false || !startsWithSentinel(source)) {
    return { ok: true, file: { ...base, script: source, bodyLineOffset: 0 } };
  }
  const parsed = parseSavedWorkflow(source);
  if (!parsed.ok) {
    return {
      ok: false,
      message: `The workflow script file ${described} starts with a \`${SAVED_WORKFLOW_SENTINEL}\` metadata block that could not be read (${parsed.reason}): ${parsed.detail}. Fix the block in that file, or remove it and pass the script alone.`,
    };
  }
  return { ok: true, file: { ...base, script: parsed.script, meta: parsed.meta, bodyLineOffset: parsed.bodyLineOffset, }, };
}
function startsWithSentinel(source: string): boolean {
  for (const line of source.split("\n")) {
    if (line.trim() === "") continue;
    return line.trim() === SAVED_WORKFLOW_SENTINEL;
  }
  return false;
}
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
