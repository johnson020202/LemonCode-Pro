import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve as resolvePath } from "node:path";
import { LCODE_AGENT_RUNTIME } from "@lcode/shared";
const packagedResourcesPath = typeof (process as NodeJS.Process & { resourcesPath?: string; }).resourcesPath === "string"
    ? (process as NodeJS.Process & { resourcesPath?: string; }).resourcesPath
    : null;
function resolveExistingPath(candidates: Array<string | null | undefined>): string | null {
    for (const candidate of candidates) {
        if (candidate && existsSync(candidate)) {
            return candidate;
        }
    }
    return null;
}
function resolvePlatformScopedBundledAgentRoots(moduleDir?: string): Array<string | null> {
    const platformKey = `${process.platform}-${process.arch}`;
    return [
        resolvePath(process.cwd(), "bundled-agents", platformKey),
        resolvePath(process.cwd(), "packages", "desktop", "bundled-agents", platformKey),
        resolvePath(process.cwd(), "..", "desktop", "bundled-agents", platformKey),
        moduleDir ? resolvePath(moduleDir, "..", "..", "desktop", "bundled-agents", platformKey) : null,
        moduleDir ? resolvePath(moduleDir, "..", "..", "bundled-agents", platformKey) : null,
    ];
}
function resolveLegacyBundledResourceRoots(moduleDir?: string): Array<string | null> {
    return [
        resolvePath(process.cwd(), "bundled-resources"),
        resolvePath(process.cwd(), "packages", "desktop", "bundled-resources"),
        resolvePath(process.cwd(), "..", "desktop", "bundled-resources"),
        moduleDir ? resolvePath(moduleDir, "..", "..", "desktop", "bundled-resources") : null,
        moduleDir ? resolvePath(moduleDir, "..", "..", "bundled-resources") : null,
    ];
}
export function findLCodeAgentRuntimeBinary(): string | null {
    const runtime = LCODE_AGENT_RUNTIME;
    const entrySegments = runtime.resolveEntrySegments(process.platform);
    const resourceSegments = [runtime.bundledResourceDir, ...entrySegments];
    const envPath = process.env[runtime.binaryEnvVar];
    if (envPath && existsSync(envPath)) {
        return envPath;
    }
    const moduleDir: string | undefined = import.meta.dirname;
    const platformScopedRoots = resolvePlatformScopedBundledAgentRoots(moduleDir);
    const legacyRoots = resolveLegacyBundledResourceRoots(moduleDir);
    const candidates = [
        packagedResourcesPath ? resolvePath(packagedResourcesPath, ...resourceSegments) : null,
        resolvePath(homedir(), ".lcode", "server", "agents", ...resourceSegments),
        ...platformScopedRoots.map((root) => root ? resolvePath(root, runtime.bundledResourceDir, ...entrySegments) : null),
        ...legacyRoots.map((root) => (root ? resolvePath(root, ...resourceSegments) : null)),
    ];
    return resolveExistingPath(candidates);
}
export function findLCodeAgentRuntimeNodeBundle(): string | null {
    const runtime = LCODE_AGENT_RUNTIME;
    const entrySegments = runtime.resolveNodeBundleSegments();
    const resourceSegments = [runtime.bundledResourceDir, ...entrySegments];
    const moduleDir: string | undefined = import.meta.dirname;
    const platformScopedRoots = resolvePlatformScopedBundledAgentRoots(moduleDir);
    const legacyRoots = resolveLegacyBundledResourceRoots(moduleDir);
    const candidates = [
        packagedResourcesPath ? resolvePath(packagedResourcesPath, ...resourceSegments) : null,
        resolvePath(homedir(), ".lcode", "server", "agents", ...resourceSegments),
        ...platformScopedRoots.map((root) => root ? resolvePath(root, runtime.bundledResourceDir, ...entrySegments) : null),
        ...legacyRoots.map((root) => (root ? resolvePath(root, ...resourceSegments) : null)),
    ];
    return resolveExistingPath(candidates);
}
