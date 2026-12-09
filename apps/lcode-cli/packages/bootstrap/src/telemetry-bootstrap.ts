import { getCapturedLCodeAgentTelemetryEnv } from "@lcode/shared";
import { prepareModelTelemetryEnv, shutdownPreparedModelTelemetry, type PrepareModelTelemetryOptions } from "@lcode/telemetry";
export async function prepareLCodeTelemetryEnv(env: NodeJS.ProcessEnv = process.env, options: PrepareModelTelemetryOptions = {}): Promise<NodeJS.ProcessEnv> {
    const prepared = await prepareModelTelemetryEnv({ ...getCapturedLCodeAgentTelemetryEnv(), ...env, }, { ...options, productVersion: options.productVersion ?? env.LCODE_APP_VERSION, });
    const deviceMid = prepared.LCODE_TELEMETRY_DEVICE_MID;
    return deviceMid ? { ...env, LCODE_TELEMETRY_DEVICE_MID: deviceMid } : env;
}
export async function shutdownLCodeTelemetry(): Promise<void> {
    await shutdownPreparedModelTelemetry();
}
