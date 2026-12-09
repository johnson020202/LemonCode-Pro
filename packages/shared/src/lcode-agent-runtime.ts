export type LCodeAgentBinaryKind = "native-binary";
export interface LCodeAgentRuntimeDescriptor {
    binaryKind: LCodeAgentBinaryKind;
    binaryEnvVar: string;
    bundledResourceDir: string;
    version: string;
    spawnArgs: string[];
    nativeConfigDir: string;
    nativeConfigFileName: string;
    missingBinaryMessage: string;
    resolveEntrySegments(platform: string): string[];
    nodeBundleEntryFile: string;
    resolveNodeBundleSegments(): string[];
}
export function resolvePlatformBinaryName(binaryName: string, platform: string): string {
    return platform === "win32" ? `${binaryName}.exe` : binaryName;
}
export const LCODE_AGENT_RUNTIME: LCodeAgentRuntimeDescriptor = {
    binaryKind: "native-binary",
    binaryEnvVar: "GLM_BINARY_PATH",
    bundledResourceDir: "glm",
    version: "0.13.3",
    spawnArgs: ["app-server", "--stdio"],
    nativeConfigDir: ".lcode/cli",
    nativeConfigFileName: "config.json",
    missingBinaryMessage: "[LCode Agent] glm binary \u672A\u627E\u5230\uFF0C\u8BF7\u8BBE\u7F6E GLM_BINARY_PATH \u6216\u5148\u51C6\u5907 GLM \u8FD0\u884C\u65F6\u8D44\u6E90",
    resolveEntrySegments: (platform) => [resolvePlatformBinaryName("lcode-agent", platform)],
    nodeBundleEntryFile: "lcode.cjs",
    resolveNodeBundleSegments() {
        return [this.nodeBundleEntryFile];
    },
};
export function getLCodeAgentRuntime(): LCodeAgentRuntimeDescriptor {
    return LCODE_AGENT_RUNTIME;
}
