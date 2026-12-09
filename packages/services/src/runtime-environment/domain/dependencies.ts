import type { DependencyReceipt } from "@lcode/shared";
import { isSha256Digest, LOCKFILE_MANAGERS, type ProjectDeclarations } from "./declarations.js";
export interface DependencyInstallPlan { manager: "pnpm" | "npm"; managerVersion?: string; command: string; lockDigest: string; }
export function buildDependencyInstallPlan(declarations: ProjectDeclarations): DependencyInstallPlan | null {
    if (declarations.ambiguousLocks || declarations.issues.length)
        return null;
    const declared = declarations.packageManager;
    const managers = new Set(declarations.lockfiles.map(({ name }) => LOCKFILE_MANAGERS[name]));
    if (!declared && managers.size !== 1)
        return null;
    const manager = declared?.key ?? managers.values().next().value;
    if (manager !== "pnpm" && manager !== "npm")
        return null;
    const name = manager === "pnpm" ? "pnpm-lock.yaml" : "package-lock.json";
    const lockfile = declarations.lockfiles.find((entry) => entry.name === name);
    if (!lockfile || !isSha256Digest(lockfile.digest))
        return null;
    return {
        manager,
        ...(declared ? { managerVersion: declared.version } : {}),
        command: manager === "pnpm" ? "pnpm install --frozen-lockfile" : "npm ci",
        lockDigest: lockfile.digest,
    };
}
export const PNPM_IMPORT_METHOD_ENV: Readonly<Record<string, string>> = { npm_config_package_import_method: "clone-or-copy", };
export function isReceiptFresh(receipt: DependencyReceipt | null, plan: DependencyInstallPlan, identity: { declarationDigest: string; nodeVersion: string; platform: string; arch: string; managerVersion?: string; manifestDigest?: string; }): boolean {
    if (!receipt || receipt.strategy !== "frozen" || receipt.exitCode !== 0)
        return false;
    return (receipt.manager === plan.manager &&
        receipt.command === plan.command &&
        receipt.lockDigest === plan.lockDigest &&
        receipt.declarationDigest === identity.declarationDigest &&
        receipt.nodeVersion === identity.nodeVersion &&
        receipt.platform === identity.platform &&
        receipt.arch === identity.arch &&
        (identity.managerVersion === undefined || receipt.managerVersion === identity.managerVersion) &&
        (identity.manifestDigest === undefined || receipt.manifestDigest === identity.manifestDigest));
}
