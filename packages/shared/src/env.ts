import type { LCodeRuntimeEnv } from "./runtimeEnv.js";
export type LCodeEnv = "test" | "production";
export type LCodeProductFlavor = "production" | "preview";
export type ArmsRumEnv = "local" | "prod";
declare const __LCODE_ENV__: string;
declare const __LCODE_PRODUCT_FLAVOR__: string;
export function normalizeLCodeEnv(value: string | undefined): LCodeEnv {
    return value?.trim().toLowerCase() === "production" ? "production" : "test";
}
export const LCODE_ENV = normalizeLCodeEnv(typeof __LCODE_ENV__ !== "undefined" ? __LCODE_ENV__ : undefined);
export function normalizeLCodeProductFlavor(value: string | undefined, lcodeEnv: LCodeEnv): LCodeProductFlavor {
    const normalized = value?.trim().toLowerCase();
    if (normalized === "production" || normalized === "preview") {
        return normalized;
    }
    return lcodeEnv === "production" ? "production" : "preview";
}
export const LCODE_PRODUCT_FLAVOR = normalizeLCodeProductFlavor(typeof __LCODE_PRODUCT_FLAVOR__ !== "undefined" ? __LCODE_PRODUCT_FLAVOR__ : undefined, LCODE_ENV);
export const LCODE_APP_VERSION_ENV = "LCODE_APP_VERSION" as const;
export const LCODE_BUILD_COMMIT_ID_ENV = "LCODE_BUILD_COMMIT_ID" as const;
export const RUNTIME_LCODE_DEBUG = typeof process !== "undefined" ? process.env.LCODE_DEBUG : undefined;
export const LCODE_TELEMETRY_ENABLED: boolean = true;
export const LCODE_TELEMETRY_REPORT_ENDPOINT = typeof process !== "undefined" ? (process.env.LCODE_TELEMETRY_REPORT_ENDPOINT ?? "") : "";
export const LCODE_ARMS_RUM_ENDPOINT = typeof process !== "undefined" ? (process.env.LCODE_ARMS_RUM_ENDPOINT ?? "") : "";
export function mapLCodeEnvToArmsRumEnv(runtimeEnv: LCodeRuntimeEnv): ArmsRumEnv {
    return runtimeEnv !== "development" && LCODE_ENV === "production" ? "prod" : "local";
}
