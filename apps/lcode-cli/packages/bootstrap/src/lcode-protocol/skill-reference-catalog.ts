import { lcodeSkillsReferenceCatalogParamsSchema, type LCodeSkillReferenceCatalogEntry, type LCodeSkillsReferenceCatalogResult } from "@lcode/shared";
import type { SkillLoadOutcome, SkillMetadata } from "@lcode/contracts";
import { listLCodeSkills } from "../skills.js";
import { parseParams, requireSession, type LCodeProtocolAgentServerContext } from "./server-types.js";
export async function getSkillReferenceCatalog(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodeSkillsReferenceCatalogResult> {
    const params = parseParams(lcodeSkillsReferenceCatalogParamsSchema, rawParams);
    if (params.sessionId) {
        const record = requireSession(context, params.sessionId);
        const outcome = await record.app.getSkillCatalog();
        return toResult("session", outcome);
    }
    const outcome = await listLCodeSkills({ env: context.deps.env, logger: context.logger, workingDirectory: params.workspace.workspacePath, });
    return toResult("workspace", outcome);
}
function toResult(authority: LCodeSkillsReferenceCatalogResult["authority"], outcome: SkillLoadOutcome): LCodeSkillsReferenceCatalogResult {
    return { authority, skills: outcome.skills.map(toReferenceCatalogEntry), };
}
function toReferenceCatalogEntry(skill: SkillMetadata): LCodeSkillReferenceCatalogEntry {
    const scope = skill.source === "plugin" ? "plugin" : skill.scope === "project" ? "workspace" : "user";
    return {
        id: `glm:${scope}:${skill.path}`,
        name: skill.name,
        description: skill.description,
        path: skill.path,
        scope,
        enabled: true,
        ...(skill.pluginName ? { pluginName: skill.pluginName } : {}),
    };
}
