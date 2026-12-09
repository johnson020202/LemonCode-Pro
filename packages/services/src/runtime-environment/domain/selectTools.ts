import { satisfies, valid, validRange } from "semver";
import { LOCKFILE_MANAGERS, type DeclarationIssue, type DeclarationSource, type ProjectDeclarations, type ToolDeclaration } from "./declarations.js";
import { checkEnginesConstraint, intersectSemverRanges } from "./engines.js";
export interface SelectedTool { key: string; version: string; source: "project-declaration" | "app-default"; }
export interface ToolSelection { tools: SelectedTool[]; issues: DeclarationIssue[]; bundledNpmVersion?: string; }
export interface ToolResolutionPlan extends ToolSelection { requests: Array<{ key: "node" | "pnpm"; constraint: string; }>; }
type AppDefaults = ReadonlyArray<{ key: string; version: string; }>;
function addIssue(issues: DeclarationIssue[], source: DeclarationSource, field: string, message: string, code: DeclarationIssue["code"] = "unsupported-declaration") {
    issues.push({ code, source, field, message });
}
function selectedManager(declarations: ProjectDeclarations, issues: DeclarationIssue[]): string {
    const manager = declarations.packageManager;
    if (manager) {
        if (!["npm", "pnpm"].includes(manager.key) || !valid(manager.version)) {
            addIssue(issues, manager.source, "packageManager", "packageManager \u5FC5\u987B\u4E3A\u53D7\u652F\u6301\u7684 npm/pnpm \u786E\u5207\u7248\u672C");
        }
        return manager.key;
    }
    const managers = new Set(declarations.lockfiles.map(({ name }) => LOCKFILE_MANAGERS[name] ?? "unknown"));
    if (managers.size > 1 || declarations.ambiguousLocks) {
        addIssue(issues, "package.json#packageManager", "lockfiles", "\u5B58\u5728\u591A\u4E2A\u5305\u7BA1\u7406\u5668\u9501\u4E14\u672A\u58F0\u660E packageManager", "configuration-conflict");
    }
    const inferred = managers.values().next().value as string | undefined;
    if (inferred && !["npm", "pnpm"].includes(inferred)) {
        addIssue(issues, "package.json#packageManager", "lockfiles", "\u6B64\u5305\u7BA1\u7406\u5668\u5C1A\u672A\u9002\u914D\u6258\u7BA1\u8FD0\u884C\u73AF\u5883");
    }
    return inferred ?? "pnpm";
}
function constraintsFor(declarations: ProjectDeclarations, key: string): ToolDeclaration[] {
    const constraints = declarations.tools.filter((tool) => tool.key === key);
    if (key === "pnpm" && declarations.packageManager?.key === "pnpm") {
        constraints.push({
            key,
            constraint: declarations.packageManager.version,
            exact: true,
            source: declarations.packageManager.source,
        });
    }
    return constraints;
}
function validateSelected(declarations: ProjectDeclarations, key: string, version: string, constraints: ToolDeclaration[], issues: DeclarationIssue[]) {
    for (const constraint of constraints) {
        if (!satisfies(version, constraint.constraint)) {
            addIssue(issues, constraint.source, key, `${version} 不满足 ${constraint.source} 中的 ${key} ${constraint.constraint}`, "configuration-conflict");
        }
    }
    if (key === "node" && declarations.engines) {
        const error = checkEnginesConstraint(version, declarations.engines);
        if (error)
            issues.push(error);
    }
}
function collectTools(declarations: ProjectDeclarations, appDefaults: AppDefaults, resolvedVersions: Readonly<Record<string, string>> | undefined): ToolResolutionPlan {
    const issues = [...declarations.issues];
    const tools: SelectedTool[] = [];
    const requests: ToolResolutionPlan["requests"] = [];
    const manager = selectedManager(declarations, issues);
    const bundledNpmVersion = manager === "npm" && declarations.packageManager
        ? (valid(declarations.packageManager.version) ?? undefined)
        : undefined;
    const keys = new Set(["node", ...declarations.tools.map((tool) => tool.key)]);
    if (manager === "pnpm")
        keys.add("pnpm");
    for (const key of keys) {
        if (key !== "node" && key !== "pnpm") {
            addIssue(issues, "mise.toml", key, "\u6B64\u5DE5\u5177\u5C1A\u672A\u9002\u914D");
            continue;
        }
        const constraints = constraintsFor(declarations, key);
        const source = constraints[0]?.source ?? "mise.toml";
        const invalid = constraints.find((item) => !item.constraint.trim() || !validRange(item.constraint));
        if (invalid) {
            addIssue(issues, invalid.source, key, "\u7248\u672C\u58F0\u660E\u5FC5\u987B\u662F\u652F\u6301\u7684\u9759\u6001 semver \u7248\u672C\u6216\u8303\u56F4");
            continue;
        }
        const exact = constraints.map((item) => valid(item.constraint)).find((value) => value !== null);
        const fixed = exact ??
            (constraints.length ? undefined : appDefaults.find((tool) => tool.key === key)?.version);
        if (fixed !== undefined || constraints.length === 0) {
            const version = fixed ? valid(fixed) : null;
            if (!version) {
                addIssue(issues, source, key, `${key} 尚未解析成确切版本`);
                continue;
            }
            validateSelected(declarations, key, version, constraints, issues);
            tools.push({ key, version, source: constraints.length ? "project-declaration" : "app-default", });
            continue;
        }
        const ranges = constraints.map((item) => item.constraint);
        if (key === "node" && declarations.engines) {
            if (!declarations.engines.constraint.trim() || !validRange(declarations.engines.constraint)) {
                addIssue(issues, declarations.engines.source, "engines.node", "\u65E0\u6548\u7684 semver engines \u7EA6\u675F");
                continue;
            }
            ranges.push(declarations.engines.constraint);
        }
        let intersection: string | null;
        try {
            intersection = intersectSemverRanges(ranges);
        }
        catch {
            addIssue(issues, source, key, "\u7248\u672C\u8303\u56F4\u8D85\u51FA\u652F\u6301\u7684\u9759\u6001 semver \u6C42\u89E3\u9650\u5236");
            continue;
        }
        if (intersection === null) {
            const sources = [
                ...constraints.map((item) => item.source),
                ...(key === "node" && declarations.engines ? [declarations.engines.source] : []),
            ];
            addIssue(issues, source, key, `${key} 在 ${[...new Set(sources)].join("\u3001")} 中的范围无交集`, "configuration-conflict");
            continue;
        }
        if (resolvedVersions === undefined) {
            requests.push({ key, constraint: intersection });
            continue;
        }
        const resolved = resolvedVersions[key];
        const version = resolved ? valid(resolved) : null;
        if (!version) {
            addIssue(issues, source, key, `${key} 尚未解析成确切版本`);
            continue;
        }
        validateSelected(declarations, key, version, constraints, issues);
        tools.push({ key, version, source: "project-declaration" });
    }
    return { tools, requests, issues, ...(bundledNpmVersion ? { bundledNpmVersion } : {}) };
}
export function buildToolResolutionPlan(declarations: ProjectDeclarations, appDefaults: AppDefaults): ToolResolutionPlan {
    return collectTools(declarations, appDefaults, undefined);
}
export function selectToolsForFreeze(declarations: ProjectDeclarations, appDefaults: AppDefaults, options: { resolvedVersions?: Readonly<Record<string, string>>; } = {}): ToolSelection {
    const { tools, issues, bundledNpmVersion } = collectTools(declarations, appDefaults, options.resolvedVersions ?? {});
    return { tools, issues, ...(bundledNpmVersion ? { bundledNpmVersion } : {}) };
}
