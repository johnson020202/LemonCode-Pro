import { posix } from "node:path";
export const REMOTE_AGENT_OFFICIAL_PLUGIN_DIR_NAME = "packages";
export const REMOTE_AGENT_OFFICIAL_PLUGIN_PACKAGE_NAMES = [ "browser-use-plugin", "lemon-workflow-plugin", ] as const;
export const REMOTE_AGENT_OFFICIAL_PLUGIN_INCLUDED_TOP_LEVEL_PATHS = [
    ".mcp.json",
    ".lcode-plugin",
    "README.md",
    "agents",
    "commands",
    "dist",
    "docs",
    "hooks",
    "output-styles",
    "package.json",
    "scripts",
    "skills",
    "templates",
] as const;
export const REMOTE_AGENT_OFFICIAL_PLUGIN_REQUIRED_RELATIVE_PATHS = [
    ...REMOTE_AGENT_OFFICIAL_PLUGIN_PACKAGE_NAMES.map((packageName) => `${packageName}/.lcode-plugin/plugin.json`),
    "browser-use-plugin/docs/api.json",
    "browser-use-plugin/docs/documents.json",
    "browser-use-plugin/docs/overview.md",
    "browser-use-plugin/docs/recording.md",
    "browser-use-plugin/docs/workflow.md",
    "browser-use-plugin/scripts/browser-client.mjs",
    "browser-use-plugin/skills/control-browser/SKILL.md",
    "browser-use-plugin/skills/web-gui-tester/SKILL.md",
    "lemon-workflow-plugin/commands/lemon.md",
    "lemon-workflow-plugin/skills/ponytail/SKILL.md",
    "lemon-workflow-plugin/skills/caveman/SKILL.md",
    "lemon-workflow-plugin/skills/dynamic-workflows/SKILL.md",
    "lemon-workflow-plugin/skills/dynamic-workflows/examples.md",
    "lemon-workflow-plugin/skills/dynamic-workflows/patterns.md",
] as const;
export function buildRemoteAgentOfficialPluginDir(remoteProviderDir: string): string {
    return posix.join(remoteProviderDir, REMOTE_AGENT_OFFICIAL_PLUGIN_DIR_NAME);
}
export function buildRemoteAgentOfficialPluginSourceRelativePath(params: { runtimeResourceDir: string; platformArch: string; }): string {
    return posix.join(params.runtimeResourceDir, params.platformArch, REMOTE_AGENT_OFFICIAL_PLUGIN_DIR_NAME);
}
export function buildRemoteAgentOfficialPluginRequiredPaths(remoteProviderDir: string): string[] {
    const remoteOfficialPluginDir = buildRemoteAgentOfficialPluginDir(remoteProviderDir);
    return REMOTE_AGENT_OFFICIAL_PLUGIN_REQUIRED_RELATIVE_PATHS.map((relativePath) => posix.join(remoteOfficialPluginDir, relativePath));
}
