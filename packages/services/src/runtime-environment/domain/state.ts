import type { RuntimeEnvironmentStatus } from "@lcode/shared";
const FORWARD: Readonly<Record<string, RuntimeEnvironmentStatus>> = {
    allocated: "resolvingTools",
    resolvingTools: "installingTools",
    installingTools: "preparingDependencies",
    preparingDependencies: "ready",
    ready: "needsUpdate",
    needsUpdate: "resolvingTools",
};
export type PreparationStage = Exclude<RuntimeEnvironmentStatus, "releasing" | "releaseBlocked" | "released">;
export function advanceStatus(current: RuntimeEnvironmentStatus, event: "step" | "ready" | "fail" | "cancel-requested" | "cancelled"): { status: PreparationStage; invalid?: boolean; };
export function advanceStatus(current: RuntimeEnvironmentStatus, event: "release" | "release-blocked" | "released"): { status: RuntimeEnvironmentStatus; invalid?: boolean; };
export function advanceStatus(current: RuntimeEnvironmentStatus, event: "step" | "ready" | "fail" | "cancel-requested" | "cancelled" | "release" | "release-blocked" | "released"): { status: RuntimeEnvironmentStatus; invalid?: boolean; } {
    if (event === "cancel-requested") {
        if (current === "cancelling" || current === "cancelled")
            return { status: current };
        if (TERMINAL_LIKE.has(current))
            return { status: current, invalid: true };
        return { status: "cancelling" };
    }
    if (event === "cancelled") {
        if (current !== "cancelling")
            return { status: current, invalid: true };
        return { status: "cancelled" };
    }
    if (event === "fail") {
        if (TERMINAL_LIKE.has(current))
            return { status: current, invalid: true };
        if (current === "cancelling")
            return { status: current, invalid: true };
        return { status: "failed" };
    }
    if (event === "ready") {
        if (current !== "preparingDependencies" && current !== "needsUpdate")
            return { status: current, invalid: true };
        return { status: "ready" };
    }
    if (event === "step") {
        const next = FORWARD[current];
        if (!next)
            return { status: current, invalid: true };
        return { status: next };
    }
    if (event === "release") {
        if (RELEASE_INPUT.has(current))
            return { status: "releasing" };
        return { status: current, invalid: true };
    }
    if (event === "release-blocked") {
        if (current !== "releasing")
            return { status: current, invalid: true };
        return { status: "releaseBlocked" };
    }
    if (current !== "releasing" && current !== "releaseBlocked")
        return { status: current, invalid: true };
    return { status: "released" };
}
const TERMINAL_LIKE: ReadonlySet<RuntimeEnvironmentStatus> = new Set([ "ready", "failed", "cancelled", "released", ]);
const RELEASE_INPUT: ReadonlySet<RuntimeEnvironmentStatus> = new Set([
    "allocated",
    "resolvingTools",
    "installingTools",
    "preparingDependencies",
    "ready",
    "needsUpdate",
    "failed",
    "cancelled",
    "releasing",
    "releaseBlocked",
]);
export function isBusyStatus(status: RuntimeEnvironmentStatus): boolean {
    return (status === "allocated" ||
        status === "resolvingTools" ||
        status === "installingTools" ||
        status === "preparingDependencies" ||
        status === "cancelling" ||
        status === "releasing");
}
export function isConsumableStatus(status: RuntimeEnvironmentStatus): boolean {
    return status === "ready" || status === "needsUpdate";
}
