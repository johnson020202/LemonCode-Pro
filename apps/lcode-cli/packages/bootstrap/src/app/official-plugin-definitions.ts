import { LCODE_OFFICIAL_PLUGIN_MARKETPLACE } from "@lcode/contracts";
export interface OfficialPluginListingSeed {
    displayName?: string;
    displayName_i18n?: Record<string, string>;
    description_i18n?: Record<string, string>;
    category?: string;
    author?: { name: string; url?: string; };
    icon?: string;
    homepage?: string;
    privacyPolicy?: string;
    termsOfService?: string;
    heroImage?: string;
    examplePrompts?: string[];
    examplePrompts_i18n?: Record<string, string[]>;
}
const OFFICIAL_BROWSER_USE_PLUGIN_NAME = "browser-use";
export const OFFICIAL_BROWSER_USE_PLUGIN_ID = `${OFFICIAL_BROWSER_USE_PLUGIN_NAME}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}`;
export const OFFICIAL_NODE_REPL_HOST_PLUGIN_NAME = "node-repl-host";
export const OFFICIAL_NODE_REPL_HOST_PLUGIN_ID = `${OFFICIAL_NODE_REPL_HOST_PLUGIN_NAME}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}`;
const OFFICIAL_CUA_PLUGIN_NAME = "computer-use";
export const OFFICIAL_CUA_PLUGIN_ID = `${OFFICIAL_CUA_PLUGIN_NAME}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}`;
export interface OfficialPluginDefinition {
    defaultEnabled?: boolean;
    listing?: OfficialPluginListingSeed;
    hostMcpServerNames?: readonly string[];
    name: string;
    requiredSeedPaths?: readonly string[];
    rootCandidates: readonly string[];
    runtimeTopLevelPaths?: readonly string[];
    version: string;
}
const ZAI_AUTHOR = { name: "Z.ai", url: "https://z.ai" } as const;
const LEMON_AUTHOR = { name: "Lemon" } as const;
const OFFICIAL_PLUGIN_ASSETS_BASE_URL = "https://cdn-zcode.z.ai/lcode/official-plugin/assets";
const OFFICIAL_NODE_REPL_HOST_REQUIRED_SEED_PATHS = ["dist/mcp/server.js"] as const;
export const OFFICIAL_BROWSER_USE_REQUIRED_SEED_PATHS = [
    "docs/api.json",
    "docs/documents.json",
    "docs/overview.md",
    "docs/recording.md",
    "docs/workflow.md",
    "scripts/browser-client.mjs",
    "skills/control-browser/SKILL.md",
    "skills/web-gui-tester/SKILL.md",
] as const;
const OFFICIAL_CUA_REQUIRED_SEED_PATHS = [ "docs/computer-use.md", "scripts/computer-use-client.mjs", "skills/computer-use/SKILL.md", ] as const;
const OFFICIAL_LCODE_GUIDE_REQUIRED_SEED_PATHS = [ "commands/guide.md", "skills/lcode-configuration-guide/SKILL.md", ] as const;
const OFFICIAL_LEMON_VIDEO_STUDIO_REQUIRED_SEED_PATHS = [ "commands/video-studio.md", "scripts/video-studio.mjs", "skills/video-studio/SKILL.md", ] as const;
const OFFICIAL_LEMON_WORKFLOW_REQUIRED_SEED_PATHS = [
    "commands/lemon.md",
    "skills/ponytail/SKILL.md",
    "skills/caveman/SKILL.md",
    "skills/dynamic-workflows/SKILL.md",
    "skills/dynamic-workflows/examples.md",
    "skills/dynamic-workflows/patterns.md",
] as const;
export const OFFICIAL_PLUGIN_DEFINITIONS: readonly OfficialPluginDefinition[] = [
    {
        defaultEnabled: true,
        name: OFFICIAL_NODE_REPL_HOST_PLUGIN_NAME,
        requiredSeedPaths: OFFICIAL_NODE_REPL_HOST_REQUIRED_SEED_PATHS,
        rootCandidates: [ "packages/node-repl-host", "../node-repl-host", "../../node-repl-host", "../../../node-repl-host", ],
        version: "0.6.0",
    },
    {
        listing: {
            author: ZAI_AUTHOR,
            category: "developer-tools",
            displayName: "Android Emulator",
            displayName_i18n: { "zh-CN": "Android \u6A21\u62DF\u5668" },
            icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/android-emulator/icon.png`,
            description_i18n: { "zh-CN": "\u63D0\u4F9B Android \u5F00\u53D1\u5DE5\u4F5C\u6D41\u4E0E\u6A21\u62DF\u5668\u81EA\u52A8\u5316\u80FD\u529B\u3002", },
        },
        name: "android-emulator",
        rootCandidates: [
            "packages/android-emulator-plugin",
            "../android-emulator-plugin",
            "../../android-emulator-plugin",
            "../../../android-emulator-plugin",
        ],
        version: "0.1.0",
    },
    {
        defaultEnabled: true,
        hostMcpServerNames: ["node_repl"],
        listing: {
            author: ZAI_AUTHOR,
            category: "productivity",
            displayName: "Browser Use",
            displayName_i18n: { "zh-CN": "\u6D4F\u89C8\u5668\u64CD\u4F5C" },
            icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/browser-use/icon.png`,
            description_i18n: { "zh-CN": "\u64CD\u4F5C LCode \u5185\u7F6E\u6D4F\u89C8\u5668\uFF0C\u68C0\u67E5\u7F51\u9875\u5E76\u9A8C\u8BC1\u4EA4\u4E92\u3002", },
        },
        name: OFFICIAL_BROWSER_USE_PLUGIN_NAME,
        requiredSeedPaths: OFFICIAL_BROWSER_USE_REQUIRED_SEED_PATHS,
        rootCandidates: [
            "packages/browser-use-plugin",
            "../browser-use-plugin",
            "../../browser-use-plugin",
            "../../../browser-use-plugin",
        ],
        version: "0.5.1",
    },
    ...([
        ["documents", "docx", "Documents", "Word\u6587\u6863"],
        ["pdf", "pdf", "PDF", "PDF"],
        ["presentations", "pptx", "Presentations", "\u6F14\u793A\u6587\u6863"],
        ["spreadsheets", "xlsx", "Spreadsheets", "\u7535\u5B50\u8868\u683C"],
    ] as const).map(([name, skill, displayName, chineseName]): OfficialPluginDefinition => ({
        defaultEnabled: true,
        listing: {
            author: ZAI_AUTHOR,
            category: "productivity",
            displayName,
            displayName_i18n: { "zh-CN": chineseName },
            icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/document-skills/icon.png`,
            description_i18n: { "zh-CN": `创建、编辑与审阅${chineseName}（${skill.toUpperCase()}）。` },
        },
        name,
        requiredSeedPaths: ["agents/visual-judge.md", `skills/${skill}/SKILL.md`],
        rootCandidates: [ `packages/${name}-plugin`, `../${name}-plugin`, `../../${name}-plugin`, `../../../${name}-plugin`, ],
        version: "0.1.7",
    })),
    {
        defaultEnabled: true,
        listing: {
            author: ZAI_AUTHOR,
            category: "productivity",
            displayName: "Image Search",
            displayName_i18n: { "zh-CN": "\u641C\u56FE" },
            description_i18n: { "zh-CN": "\u67E5\u627E\u63D2\u56FE\u4E0E\u53C2\u8003\u914D\u56FE\u3002" },
        },
        name: "image-search",
        requiredSeedPaths: [".mcp.json"],
        rootCandidates: [
            "packages/image-search-plugin",
            "../image-search-plugin",
            "../../image-search-plugin",
            "../../../image-search-plugin",
        ],
        version: "0.1.1",
    },
    {
        listing: {
            author: ZAI_AUTHOR,
            category: "developer-tools",
            displayName: "iOS Simulator",
            displayName_i18n: { "zh-CN": "iOS \u6A21\u62DF\u5668" },
            icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/ios-simulator/icon.png`,
            description_i18n: { "zh-CN": "\u63D0\u4F9B iOS \u5F00\u53D1\u5DE5\u4F5C\u6D41\u4E0E\u6A21\u62DF\u5668\u81EA\u52A8\u5316\u80FD\u529B\u3002", },
        },
        name: "ios-simulator",
        rootCandidates: [
            "packages/ios-simulator-plugin",
            "../ios-simulator-plugin",
            "../../ios-simulator-plugin",
            "../../../ios-simulator-plugin",
        ],
        version: "0.1.0",
    },
    {
        listing: {
            author: ZAI_AUTHOR,
            category: "utilities",
            displayName: "Restore Legacy Sessions",
            displayName_i18n: { "zh-CN": "\u6062\u590D\u65E7\u7248\u4F1A\u8BDD" },
            icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/restore-legacy-sessions/icon.png`,
            description_i18n: { "zh-CN": "\u5C06\u65E7\u7248\u4F1A\u8BDD\u6062\u590D\u4E3A LCode \u4EFB\u52A1\u4E0E\u4F1A\u8BDD\u8BB0\u5F55\u3002", },
        },
        name: "restore-legacy-sessions",
        rootCandidates: [
            "packages/restore-legacy-sessions-plugin",
            "../restore-legacy-sessions-plugin",
            "../../restore-legacy-sessions-plugin",
            "../../../restore-legacy-sessions-plugin",
        ],
        version: "0.1.0",
    },
    {
        defaultEnabled: true,
        name: "plugin-creator",
        version: "0.1.0",
        listing: {
            author: ZAI_AUTHOR,
            category: "utilities",
            displayName: "Plugin Creator",
            displayName_i18n: { "zh-CN": "\u63D2\u4EF6\u521B\u5EFA\u5668" },
            description_i18n: {
                "zh-CN": "\u5F00\u53D1\u3001\u6821\u9A8C LCode \u63D2\u4EF6\uFF0C\u5B8C\u6210\u672C\u5730 dev \u5E02\u573A\u5B89\u88C5\u3001\u8BD5\u7528\u4E0E\u66F4\u65B0\u3002",
            },
        },
        rootCandidates: [
            "config/builtin-plugins/plugin-creator-plugin",
            "../../config/builtin-plugins/plugin-creator-plugin",
            "../../../config/builtin-plugins/plugin-creator-plugin",
            "packages/plugin-creator-plugin",
            "../plugin-creator-plugin",
            "../../plugin-creator-plugin",
            "../../../plugin-creator-plugin",
        ],
        requiredSeedPaths: [
            "skills/plugin-creator/SKILL.md",
            "skills/plugin-creator/scripts/create-basic-plugin.mjs",
            "skills/plugin-creator/scripts/marketplace-files.mjs",
            "skills/plugin-creator/scripts/upsert-dev-marketplace.mjs",
            "skills/plugin-creator/scripts/scaffold-files.mjs",
            "skills/plugin-creator/scripts/validate-plugin.mjs",
            "skills/plugin-creator/references/plugin-json-spec.md",
            "skills/plugin-creator/references/installing-and-updating.md",
        ],
    },
    {
        defaultEnabled: true,
        listing: {
            author: ZAI_AUTHOR,
            category: "utilities",
            displayName: "Skill Creator",
            displayName_i18n: { "zh-CN": "\u6280\u80FD\u521B\u5EFA\u5668" },
            icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/skill-creator/icon.png`,
            description_i18n: { "zh-CN": "\u521B\u5EFA\u3001\u7F16\u8F91\u548C\u9A8C\u8BC1\u53EF\u590D\u7528\u7684 LCode \u6280\u80FD\u3002" },
        },
        name: "skill-creator",
        rootCandidates: [
            "config/builtin-plugins/skill-creator-plugin",
            "../../config/builtin-plugins/skill-creator-plugin",
            "../../../config/builtin-plugins/skill-creator-plugin",
            "packages/skill-creator-plugin",
            "../skill-creator-plugin",
            "../../skill-creator-plugin",
            "../../../skill-creator-plugin",
        ],
        version: "0.1.0",
    },
    {
        defaultEnabled: true,
        listing: {
            author: { name: "Lemon" },
            category: "developer-tools",
            displayName: "Lemon Workflow",
            displayName_i18n: { "zh-CN": "Lemon \u5DE5\u4F5C\u6D41" },
            description_i18n: {
                "zh-CN": "\u4F7F\u7528 Ponytail \u4E0E Caveman \u89C4\u5219\u542F\u52A8\u3001\u6062\u590D\u548C\u4FEE\u8BA2 LCode \u52A8\u6001\u5DE5\u4F5C\u6D41\u3002",
            },
            examplePrompts: ["/lemon review the current changes with a dynamic workflow"],
            examplePrompts_i18n: { "zh-CN": ["/lemon \u7528\u52A8\u6001\u5DE5\u4F5C\u6D41\u5BA1\u67E5\u5F53\u524D\u6539\u52A8"], },
        },
        name: "lemon-workflow",
        requiredSeedPaths: OFFICIAL_LEMON_WORKFLOW_REQUIRED_SEED_PATHS,
        rootCandidates: [
            "apps/lcode-cli/packages/lemon-workflow-plugin",
            "packages/lemon-workflow-plugin",
            "../lemon-workflow-plugin",
            "../../lemon-workflow-plugin",
            "../../../lemon-workflow-plugin",
        ],
        version: "0.1.1",
    },
    {
        defaultEnabled: true,
        listing: {
            author: { name: "Lemon" },
            category: "productivity",
            displayName: "Lemon Video Studio",
            displayName_i18n: { "zh-CN": "Lemon \u89C6\u9891\u5DE5\u574A" },
            description_i18n: {
                "zh-CN": "\u68C0\u67E5\u3001\u88C1\u526A\u3001\u7F16\u6392\u4E0E\u5408\u6210\u5DE5\u4F5C\u533A\u77ED\u89C6\u9891\u5A92\u4F53\u8D44\u4EA7\u3002",
            },
            examplePrompts: ["/video-studio inspect workspace clips"],
            examplePrompts_i18n: { "zh-CN": ["/video-studio \u68C0\u67E5\u5DE5\u4F5C\u533A\u89C6\u9891\u7247\u6BB5"], },
        },
        name: "lemon-video-studio",
        requiredSeedPaths: OFFICIAL_LEMON_VIDEO_STUDIO_REQUIRED_SEED_PATHS,
        rootCandidates: [
            "config/builtin-plugins/lemon-video-studio-plugin",
            "../../config/builtin-plugins/lemon-video-studio-plugin",
            "../../../config/builtin-plugins/lemon-video-studio-plugin",
            "packages/lemon-video-studio-plugin",
            "../lemon-video-studio-plugin",
            "../../lemon-video-studio-plugin",
            "../../../lemon-video-studio-plugin",
        ],
        version: "0.1.1",
    },
    {
        defaultEnabled: true,
        listing: {
            author: ZAI_AUTHOR,
            category: "utilities",
            displayName: "LCode Guide",
            displayName_i18n: { "zh-CN": "LCode \u4F7F\u7528\u6307\u5357" },
            icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/lcode-guide/icon.png`,
            description_i18n: {
                "zh-CN": "\u63D0\u4F9B LCode \u914D\u7F6E\u6307\u5357\u4E0E\u63D2\u4EF6\u3001\u6280\u80FD\u3001MCP\u3001\u547D\u4EE4\u548C\u94A9\u5B50\u8BCA\u65AD\u3002",
            },
            examplePrompts: [ "How do I configure MCP servers in LCode?", "Diagnose my current LCode setup", ],
            examplePrompts_i18n: {
                "zh-CN": ["LCode \u91CC\u600E\u4E48\u914D\u7F6E MCP \u670D\u52A1\u5668\uFF1F", "\u5E2E\u6211\u8BCA\u65AD\u5F53\u524D\u7684 LCode \u914D\u7F6E"],
            },
        },
        name: "lcode-guide",
        requiredSeedPaths: OFFICIAL_LCODE_GUIDE_REQUIRED_SEED_PATHS,
        rootCandidates: [
            "config/builtin-plugins/lcode-guide-plugin",
            "../../config/builtin-plugins/lcode-guide-plugin",
            "../../../config/builtin-plugins/lcode-guide-plugin",
            "packages/lcode-guide-plugin",
            "../lcode-guide-plugin",
            "../../lcode-guide-plugin",
            "../../../lcode-guide-plugin",
        ],
        version: "0.1.0",
    },
    {
        name: "computer-use",
        hostMcpServerNames: ["node_repl"],
        listing: {
            author: LEMON_AUTHOR,
            category: "productivity",
            displayName: "Computer Use",
            displayName_i18n: { "zh-CN": "\u7535\u8111\u63A7\u5236" },
            description_i18n: {
                "zh-CN": "\u81EA\u52A8\u5316\u684C\u9762\u5E94\u7528\uFF1A\u667A\u80FD\u4F53\u9A71\u52A8\u9F20\u6807\u3001\u952E\u76D8\u4E0E\u754C\u9762\u5143\u7D20\uFF0C\u4EE3\u4F60\u5B8C\u6210\u5B9E\u9645\u4EFB\u52A1\u3002",
            },
            icon: `${OFFICIAL_PLUGIN_ASSETS_BASE_URL}/lcode-cua/icon.png`,
        },
        rootCandidates: [
            "apps/lcode-cli/packages/lcode-cua-plugin",
            "packages/lcode-cua-plugin",
            "../lcode-cua-plugin",
            "../../lcode-cua-plugin",
            "../../../lcode-cua-plugin",
        ],
        requiredSeedPaths: OFFICIAL_CUA_REQUIRED_SEED_PATHS,
        runtimeTopLevelPaths: [],
        version: "0.1.1",
    },
];
export const DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS: ReadonlySet<string> = new Set(OFFICIAL_PLUGIN_DEFINITIONS.filter((definition) => definition.defaultEnabled).map((definition) => `${definition.name}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}`));
export function resolveOfficialPluginHostMcpServerNames(pluginId: string): string[] {
    const definition = OFFICIAL_PLUGIN_DEFINITIONS.find((candidate) => `${candidate.name}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}` === pluginId);
    return definition?.hostMcpServerNames ? [...definition.hostMcpServerNames] : [];
}
export function resolveOfficialPluginNameByHostMcpServerName(serverName: string): string | undefined {
    return OFFICIAL_PLUGIN_DEFINITIONS.find((definition) => definition.hostMcpServerNames?.includes(serverName))?.name;
}
