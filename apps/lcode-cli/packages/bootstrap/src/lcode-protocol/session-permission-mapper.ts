import { type LCodePendingPermission } from "@lcode/shared";
import { type PendingPermission } from "@lcode/contracts";
import { buildProtocolPermissionOptions, toLegacyPermissionOptionsPolicy } from "./permission-options.js";
import { asRecord, stringValue } from "./session-mapper-values.js";
export function mapPendingPermission(permission: PendingPermission): LCodePendingPermission {
  return {
    input: permission.input,
    ...(permission.origin ? { origin: permission.origin } : {}),
    options: buildProtocolPermissionOptions({ ...permission, optionsPolicy: toLegacyPermissionOptionsPolicy(permission.optionsPolicy), }),
    reason: permission.reason ?? "",
    requestId: permission.requestId ?? permission.toolCallId,
    requestedAt: permission.requestedAt.getTime(),
    riskLevel: permission.riskLevel,
    toolCallId: permission.toolCallId,
    toolName: permission.toolName,
  };
}
export function mapPermissionRequestedPayload(payload: unknown): Record<string, unknown> {
  const { display: _display, optionsPolicy, ...record } = asRecord(payload);
  const toolName = stringValue(record.toolName) ?? "unknown";
  return {
    ...record,
    options: buildProtocolPermissionOptions({
      input: record.input,
      suggestedPermissionUpdates: Array.isArray(record.suggestedPermissionUpdates)
        ? (record.suggestedPermissionUpdates as PendingPermission["suggestedPermissionUpdates"])
        : undefined,
      optionsPolicy: toLegacyPermissionOptionsPolicy(optionsPolicy),
      toolName,
    }),
  };
}
