import type { LCodeProvider } from "@lcode/shared";
type SkillSourceType = "glm" | "unknown";
function resolveSkillSourceType(skillPath: string): SkillSourceType {
  const normalized = skillPath.replaceAll("\\", "/").toLowerCase();
  if (normalized.includes("/.lcode/skills/")) {
    return "glm";
  }
  if (normalized.includes("/.lcode/cli/plugins/cache/")) {
    return "glm";
  }
  return "unknown";
}
const SKILL_ID_PROVIDER_RE = /^glm:/;
function isLcodeSkill(skill: { id?: string; path: string; scope?: string }): boolean {
  return (
    skill.scope === "plugin" ||
    (typeof skill.id === "string" && SKILL_ID_PROVIDER_RE.test(skill.id)) ||
    resolveSkillSourceType(skill.path) === "glm"
  );
}
export function filterSkillsForProvider<T extends { path: string; id?: string; scope?: string }>(
  skills: T[],
  _legacyProvider: LCodeProvider,
): T[] {
  return skills.filter(isLcodeSkill);
}
