import { resolveLCodeRuntimeEnv } from "@lcode/shared";
type EffectiveNodeEnv = "development" | "production";
function resolveEffectiveNodeEnv(env: Record<string, string | undefined> = process.env): EffectiveNodeEnv {
    const runtimeEnv = resolveLCodeRuntimeEnv(env);
    return runtimeEnv === "development" ? "development" : "production";
}
export function isEffectiveDevelopmentNodeEnv(env: Record<string, string | undefined> = process.env): boolean {
    return resolveEffectiveNodeEnv(env) === "development";
}
