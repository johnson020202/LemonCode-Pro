import { z } from "zod";
import { nonEmptyStringSchema } from "./validation.js";
export const REMOTE_CONTROL_PROTO_VERSION = 1;
export const DEFAULT_REMOTE_CONTROL_WORKER_BASE_URL = "https://code.lemon.vin";
export const DEFAULT_REMOTE_CONTROL_PAIRING_TTL_MS = 300000;
export const REMOTE_CONTROL_MAX_PERSISTED_DEVICES = 64;
export const REMOTE_CONTROL_DEVICE_NAME_MAX_LENGTH = 64;
export const REMOTE_CONTROL_UA_MAX_LENGTH = 256;
export const REMOTE_CONTROL_PAIRING_FRAGMENT_KEY = "c";
const base64UrlSchema = z
    .string()
    .min(1)
    .regex(/^[A-Za-z0-9_-]+$/, "must be base64url");
function assertNoControlCharacters(value: string): boolean {
    for (const char of value) {
        const codePoint = char.codePointAt(0) ?? 0;
        if (codePoint <= 31 || codePoint === 127) {
            return false;
        }
    }
    return true;
}
export const remoteControlRoomCreateFrameSchema = z
    .object({
    type: z.literal("room.create"),
    proto: z.literal(REMOTE_CONTROL_PROTO_VERSION),
    roomId: base64UrlSchema,
    capHash: base64UrlSchema,
    ttlMs: z.number().int().positive(),
    multiDevice: z.literal(true).optional(),
    devices: z
        .array(z
        .object({ deviceId: nonEmptyStringSchema, credHash: base64UrlSchema, deviceName: z.string().max(REMOTE_CONTROL_DEVICE_NAME_MAX_LENGTH), })
        .strict())
        .max(REMOTE_CONTROL_MAX_PERSISTED_DEVICES),
})
    .strict();
export type RemoteControlRoomCreateFrame = z.infer<typeof remoteControlRoomCreateFrameSchema>;
export const remoteControlRoomStopFrameSchema = z.object({ type: z.literal("room.stop") }).strict();
export type RemoteControlRoomStopFrame = z.infer<typeof remoteControlRoomStopFrameSchema>;
export const remoteControlDeviceRevokeFrameSchema = z
    .object({ type: z.literal("device.revoke"), deviceId: nonEmptyStringSchema })
    .strict();
export type RemoteControlDeviceRevokeFrame = z.infer<typeof remoteControlDeviceRevokeFrameSchema>;
export const remoteControlPairingAcceptFrameSchema = z
    .object({ type: z.literal("pairing.accept"), requestId: nonEmptyStringSchema })
    .strict();
export type RemoteControlPairingAcceptFrame = z.infer<typeof remoteControlPairingAcceptFrameSchema>;
export const remoteControlPairingRejectFrameSchema = z
    .object({ type: z.literal("pairing.reject"), requestId: nonEmptyStringSchema, reason: z.string().max(256), })
    .strict();
export type RemoteControlPairingRejectFrame = z.infer<typeof remoteControlPairingRejectFrameSchema>;
export const remoteControlPairingRefreshFrameSchema = z
    .object({ type: z.literal("pairing.refresh"), capHash: base64UrlSchema, ttlMs: z.number().int().positive(), })
    .strict();
export const remoteControlBridgeCloseFrameSchema = z
    .object({ type: z.literal("bridge.close"), deviceId: nonEmptyStringSchema, code: z.union([z.literal(4003), z.literal(1013)]), })
    .strict();
export const remoteControlPairingCancelledFrameSchema = z
    .object({ type: z.literal("pairing.cancelled"), roomId: base64UrlSchema, requestId: nonEmptyStringSchema, })
    .strict();
export type RemoteControlPairingCancelledFrame = z.infer<typeof remoteControlPairingCancelledFrameSchema>;
export const remoteControlPingFrameSchema = z.object({ type: z.literal("ping") }).strict();
export const remoteControlPongFrameSchema = z.object({ type: z.literal("pong") }).strict();
export type RemoteControlPingFrame = z.infer<typeof remoteControlPingFrameSchema>;
export type RemoteControlPongFrame = z.infer<typeof remoteControlPongFrameSchema>;
export const remoteControlRoomReadyFrameSchema = z
    .object({
    type: z.literal("room.ready"),
    proto: z.literal(REMOTE_CONTROL_PROTO_VERSION),
    roomId: base64UrlSchema,
    expiresAt: z.number().int().positive().nullable(),
    multiDevice: z.literal(true).optional(),
})
    .strict();
export type RemoteControlRoomReadyFrame = z.infer<typeof remoteControlRoomReadyFrameSchema>;
export const remoteControlPairingRequestedFrameSchema = z
    .object({
    type: z.literal("pairing.requested"),
    proto: z.literal(REMOTE_CONTROL_PROTO_VERSION),
    requestId: nonEmptyStringSchema,
    roomId: base64UrlSchema,
    deviceName: z
        .string()
        .min(1)
        .max(REMOTE_CONTROL_DEVICE_NAME_MAX_LENGTH)
        .refine(assertNoControlCharacters, "must not contain control characters"),
    ua: z
        .string()
        .max(REMOTE_CONTROL_UA_MAX_LENGTH)
        .refine(assertNoControlCharacters, "must not contain control characters"),
})
    .strict();
export type RemoteControlPairingRequestedFrame = z.infer<typeof remoteControlPairingRequestedFrameSchema>;
export const remoteControlPairingAcceptedFrameSchema = z
    .object({
    type: z.literal("pairing.accepted"),
    requestId: nonEmptyStringSchema,
    roomId: base64UrlSchema,
    deviceId: nonEmptyStringSchema,
    deviceName: z.string().max(REMOTE_CONTROL_DEVICE_NAME_MAX_LENGTH),
    credHash: base64UrlSchema,
    grantedAt: z.number().int().positive(),
})
    .strict();
export type RemoteControlPairingAcceptedFrame = z.infer<typeof remoteControlPairingAcceptedFrameSchema>;
export const remoteControlRoomInvalidatedFrameSchema = z
    .object({ type: z.literal("room.invalidated"), roomId: base64UrlSchema, failCount: z.number().int().nonnegative(), reason: z.string(), })
    .strict();
export type RemoteControlRoomInvalidatedFrame = z.infer<typeof remoteControlRoomInvalidatedFrameSchema>;
export const remoteControlRoomExpiredFrameSchema = z
    .object({ type: z.literal("room.expired"), roomId: base64UrlSchema })
    .strict();
export type RemoteControlRoomExpiredFrame = z.infer<typeof remoteControlRoomExpiredFrameSchema>;
export const remoteControlBridgeOpenFrameSchema = z
    .object({
    type: z.literal("bridge.open"),
    proto: z.literal(REMOTE_CONTROL_PROTO_VERSION),
    deviceId: nonEmptyStringSchema,
    resumed: z.boolean(),
    connected: z.boolean().optional(),
    deviceName: z.string().max(REMOTE_CONTROL_DEVICE_NAME_MAX_LENGTH).optional(),
})
    .strict();
export type RemoteControlBridgeOpenFrame = z.infer<typeof remoteControlBridgeOpenFrameSchema>;
export const remoteControlBridgeDetachedFrameSchema = z
    .object({ type: z.literal("bridge.detached"), deviceId: nonEmptyStringSchema })
    .strict();
export type RemoteControlBridgeDetachedFrame = z.infer<typeof remoteControlBridgeDetachedFrameSchema>;
export const remoteControlPeerDisconnectedFrameSchema = z
    .object({ type: z.literal("peer.disconnected"), deviceId: nonEmptyStringSchema, side: z.literal("client"), })
    .strict();
export type RemoteControlPeerDisconnectedFrame = z.infer<typeof remoteControlPeerDisconnectedFrameSchema>;
export const remoteControlErrorFrameSchema = z
    .object({ type: z.literal("error"), code: z.string(), message: z.string() })
    .strict();
export type RemoteControlErrorFrame = z.infer<typeof remoteControlErrorFrameSchema>;
export const remoteControlHostSocketFrameSchema = z.discriminatedUnion("type", [
    remoteControlRoomReadyFrameSchema,
    remoteControlPairingRequestedFrameSchema,
    remoteControlPairingAcceptedFrameSchema,
    remoteControlPairingCancelledFrameSchema,
    remoteControlRoomInvalidatedFrameSchema,
    remoteControlRoomExpiredFrameSchema,
    remoteControlBridgeOpenFrameSchema,
    remoteControlBridgeDetachedFrameSchema,
    remoteControlPeerDisconnectedFrameSchema,
    remoteControlPongFrameSchema,
    remoteControlErrorFrameSchema,
]);
export type RemoteControlHostSocketFrame = z.infer<typeof remoteControlHostSocketFrameSchema>;
export function buildRemotePairingUrl(params: { workerBaseUrl: string; roomId: string; capability: string; }): string {
    const base = params.workerBaseUrl.replace(/\/+$/g, "");
    return `${base}/p/${encodeURIComponent(params.roomId)}#${REMOTE_CONTROL_PAIRING_FRAGMENT_KEY}=${encodeURIComponent(params.capability)}`;
}
export function parseRemotePairingCapabilityFragment(hash: string): string | null {
    const value = hash.startsWith("#") ? hash.slice(1) : hash;
    if (!value)
        return null;
    for (const segment of value.split("&")) {
        const separator = segment.indexOf("=");
        if (separator <= 0)
            continue;
        if (segment.slice(0, separator) !== REMOTE_CONTROL_PAIRING_FRAGMENT_KEY)
            continue;
        const capability = decodeURIComponent(segment.slice(separator + 1)).trim();
        return capability.length > 0 ? capability : null;
    }
    return null;
}
const localhostHostPattern = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/;
export function normalizeRemoteControlWorkerBaseUrl(rawUrl: string): string | null {
    const trimmed = rawUrl.trim().replace(/\/+$/g, "");
    if (!trimmed)
        return null;
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    }
    catch {
        return null;
    }
    if (parsed.pathname && parsed.pathname !== "/")
        return null;
    if (parsed.protocol === "https:")
        return parsed.origin;
    if (parsed.protocol === "http:" && localhostHostPattern.test(parsed.hostname)) {
        return parsed.origin;
    }
    return null;
}
export function isDefaultRemoteControlWorkerBaseUrl(rawUrl: string): boolean {
    return normalizeRemoteControlWorkerBaseUrl(rawUrl) === DEFAULT_REMOTE_CONTROL_WORKER_BASE_URL;
}
export const remotePairingMirrorTargetSchema = z.discriminatedUnion("kind", [
    z
        .object({
        kind: z.literal("remote"),
        windowId: z.number().int().positive(),
        remoteSessionId: nonEmptyStringSchema,
        workspacePath: nonEmptyStringSchema,
        workspaceIdentity: nonEmptyStringSchema,
    })
        .strict(),
    z
        .object({
        kind: z.literal("local"),
        windowId: z.number().int().positive(),
        workspacePath: nonEmptyStringSchema,
        workspaceIdentity: nonEmptyStringSchema,
    })
        .strict(),
]);
export type RemotePairingMirrorTarget = z.infer<typeof remotePairingMirrorTargetSchema>;
export const remotePairingStartRequestSchema = z
    .object({ target: remotePairingMirrorTargetSchema.optional() })
    .strict();
export type RemotePairingStartRequest = z.infer<typeof remotePairingStartRequestSchema>;
export const remotePairingStartResultSchema = z.discriminatedUnion("success", [
    z
        .object({
        success: z.literal(true),
        roomId: nonEmptyStringSchema,
        pairingUrl: nonEmptyStringSchema,
        expiresAt: z.number().int().positive(),
    })
        .strict(),
    z.object({ success: z.literal(false), error: nonEmptyStringSchema }).strict(),
]);
export type RemotePairingStartResult = z.infer<typeof remotePairingStartResultSchema>;
export const remotePairingDecideRequestSchema = z
    .object({ requestId: nonEmptyStringSchema, accept: z.boolean() })
    .strict();
export type RemotePairingDecideRequest = z.infer<typeof remotePairingDecideRequestSchema>;
export const remotePairingStatePushSchema = z
    .object({
    state: z.enum(["waiting", "pairing", "bridged", "reconnecting", "stopped", "error"]),
    roomId: nonEmptyStringSchema.optional(),
    expiresAt: z.number().int().positive().nullable().optional(),
    pendingDevice: z
        .object({ requestId: nonEmptyStringSchema, deviceName: z.string(), ua: z.string(), })
        .strict()
        .optional(),
    error: z.string().optional(),
    multiDevice: z.boolean().optional(),
    pendingDevices: z
        .array(z
        .object({ requestId: nonEmptyStringSchema, deviceName: z.string(), ua: z.string(), })
        .strict())
        .max(REMOTE_CONTROL_MAX_PERSISTED_DEVICES)
        .optional(),
    connections: z
        .array(z
        .object({ deviceId: nonEmptyStringSchema, deviceName: z.string(), connected: z.boolean(), })
        .strict())
        .max(REMOTE_CONTROL_MAX_PERSISTED_DEVICES)
        .optional(),
})
    .strict();
export type RemotePairingStatePush = z.infer<typeof remotePairingStatePushSchema>;
export const remoteControlDeviceSchema = z
    .object({ deviceId: nonEmptyStringSchema, deviceName: z.string(), grantedAt: z.number().int().positive(), lastSeenAt: z.number().int().positive(), })
    .strict();
export type RemoteControlDevice = z.infer<typeof remoteControlDeviceSchema>;
export const remoteControlPersistedDeviceSchema = remoteControlDeviceSchema.extend({ credHash: base64UrlSchema, });
export type RemoteControlPersistedDevice = z.infer<typeof remoteControlPersistedDeviceSchema>;
export const remoteDevicesRefreshResultSchema = z
    .object({ devices: z.array(remoteControlDeviceSchema).max(REMOTE_CONTROL_MAX_PERSISTED_DEVICES) })
    .strict();
export type RemoteDevicesRefreshResult = z.infer<typeof remoteDevicesRefreshResultSchema>;
export const remoteDeviceRevokeRequestSchema = z
    .object({ deviceId: nonEmptyStringSchema })
    .strict();
export type RemoteDeviceRevokeRequest = z.infer<typeof remoteDeviceRevokeRequestSchema>;
export const remoteControlConfigSchema = z
    .object({
    enabled: z.boolean(),
    workerBaseUrl: z.string(),
    hasAccessKey: z.boolean(),
    pairingTtlMs: z.number().int().positive(),
    allowNewDevices: z.boolean(),
    idleDisconnectMs: z.number().int().nonnegative(),
})
    .strict();
export type RemoteControlConfig = z.infer<typeof remoteControlConfigSchema>;
export const remoteControlConfigSnapshotSchema = remoteControlConfigSchema.extend({ pairing: remotePairingStatePushSchema.nullable(), pairingUrl: nonEmptyStringSchema.nullable(), });
export type RemoteControlConfigSnapshot = z.infer<typeof remoteControlConfigSnapshotSchema>;
export const remoteControlConfigSetRequestSchema = z
    .object({
    enabled: z.boolean().optional(),
    workerBaseUrl: z.string().optional(),
    accessKey: z.string().min(32).max(256).optional(),
    pairingTtlMs: z.number().int().positive().optional(),
    allowNewDevices: z.boolean().optional(),
    idleDisconnectMs: z.number().int().nonnegative().optional(),
})
    .strict();
export type RemoteControlConfigSetRequest = z.infer<typeof remoteControlConfigSetRequestSchema>;
export const remoteControlConfigSetResultSchema = z
    .object({ success: z.boolean(), error: z.string().optional() })
    .strict();
export type RemoteControlConfigSetResult = z.infer<typeof remoteControlConfigSetResultSchema>;
export const remoteControlTestResultSchema = z
    .object({ success: z.boolean(), error: z.string().optional(), latencyMs: z.number().int().nonnegative().optional(), })
    .strict();
export type RemoteControlTestResult = z.infer<typeof remoteControlTestResultSchema>;
