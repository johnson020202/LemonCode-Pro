import { createHash } from "node:crypto";
interface BuildAgentTelemetrySpawnEnvInput {
    telemetryEnv: Record<string, string>;
    deviceMid?: string;
    userId?: string;
    runtimeSurface: "desktop_local_host" | "remote_workspace_host";
}
export function buildAgentTelemetrySpawnEnv(input: BuildAgentTelemetrySpawnEnvInput): Record<string, string> {
    if (!input.telemetryEnv.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT &&
        !input.telemetryEnv.OTEL_EXPORTER_OTLP_ENDPOINT) {
        return {};
    }
    const deviceMid = input.deviceMid?.trim();
    const userId = input.userId?.trim();
    return {
        ...input.telemetryEnv,
        ...(deviceMid ? { LCODE_TELEMETRY_DEVICE_MID: deviceMid } : {}),
        ...(userId
            ? {
                LCODE_TELEMETRY_IDENTITY_STATE: "authenticated",
                LCODE_TELEMETRY_USER_SUBJECT_ID: createHash("sha256").update(userId).digest("hex"),
            }
            : { LCODE_TELEMETRY_IDENTITY_STATE: deviceMid ? "anonymous" : "unknown", }),
        LCODE_TELEMETRY_RUNTIME_SURFACE: input.runtimeSurface,
    };
}
