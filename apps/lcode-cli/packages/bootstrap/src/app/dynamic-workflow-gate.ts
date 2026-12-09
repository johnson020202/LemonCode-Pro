import { join } from "node:path";
import type { SkillRoot } from "@lcode/contracts";
export const DYNAMIC_WORKFLOW_GATED_COMMAND_NAMES: readonly string[] = ["workflow"];
const DYNAMIC_WORKFLOW_SKILL_DIRECTORY_NAME = "dynamic-workflows";
const SKILL_MANIFEST_FILE_NAME = "SKILL.md";
export function collectDynamicWorkflowDisabledSkillPaths(pluginSkillRoots: readonly SkillRoot[]): string[] {
    return pluginSkillRoots.map((root) => join(root.path, DYNAMIC_WORKFLOW_SKILL_DIRECTORY_NAME, SKILL_MANIFEST_FILE_NAME));
}
