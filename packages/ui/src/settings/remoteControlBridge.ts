import type { IPlatformService, RemoteControlConfigSetRequest, RemoteControlConfigSetResult, RemoteControlConfigSnapshot, RemoteControlTestResult, RemoteDevicesRefreshResult, RemotePairingDecideRequest, RemotePairingStartRequest, RemotePairingStartResult, RemotePairingStatePush } from "@lcode/shared";
export type { RemoteControlConfigSnapshot, RemoteControlConfigSnapshot as RemoteControlConfig, RemoteControlConfigSetRequest, RemoteControlConfigSetResult, RemoteControlDevice, RemoteDevicesRefreshResult, RemotePairingDecideRequest, RemotePairingStartRequest, RemotePairingStartResult, RemotePairingStatePush } from "@lcode/shared";
export type RemotePairingPendingDevice = NonNullable<RemotePairingStatePush["pendingDevice"]>;
export type RemotePairingStateEvent = RemotePairingStatePush;
export type RemotePairingPhase = RemotePairingStatePush["state"];
export type RemoteControlConfigPatch = RemoteControlConfigSetRequest;
export type { RemoteControlTestResult } from "@lcode/shared";
export interface RemoteControlPlatformBridge {
    startRemotePairing(request?: RemotePairingStartRequest): Promise<RemotePairingStartResult>;
    stopRemotePairing(): Promise<void>;
    decideRemotePairing(request: RemotePairingDecideRequest): Promise<void>;
    onRemotePairingState(handler: (state: RemotePairingStatePush) => void): () => void;
    listRemoteDevices(): Promise<RemoteDevicesRefreshResult>;
    revokeRemoteDevice(deviceId: string): Promise<void>;
    getRemoteControlConfig(): Promise<RemoteControlConfigSnapshot>;
    setRemoteControlConfig(request: RemoteControlConfigSetRequest): Promise<RemoteControlConfigSetResult>;
    testRemoteControlConnection?(): Promise<RemoteControlTestResult>;
}
export const REMOTE_PAIRING_PLACEHOLDER_WINDOW_ID = 1;
export function buildRemotePairingMirrorTarget(params: { remoteSessionId?: string | null; workspacePath?: string | null; workspaceIdentity?: string | null; }): NonNullable<RemotePairingStartRequest["target"]> | null {
    const remoteSessionId = params.remoteSessionId?.trim();
    const workspacePath = params.workspacePath?.trim();
    if (!workspacePath) {
        return null;
    }
    const workspaceIdentity = params.workspaceIdentity?.trim() || workspacePath;
    if (remoteSessionId) {
        return {
            kind: "remote",
            workspacePath,
            workspaceIdentity,
            remoteSessionId,
            windowId: REMOTE_PAIRING_PLACEHOLDER_WINDOW_ID,
        };
    }
    return { kind: "local", workspacePath, workspaceIdentity, windowId: REMOTE_PAIRING_PLACEHOLDER_WINDOW_ID, };
}
function isFunction(value: unknown): value is (...args: never[]) => unknown {
    return typeof value === "function";
}
export function resolveRemoteControlBridge(platform: IPlatformService | null | undefined): RemoteControlPlatformBridge | null {
    const candidates = platform as Partial<RemoteControlPlatformBridge> | null | undefined;
    if (!candidates)
        return null;
    const required = [
        "startRemotePairing",
        "stopRemotePairing",
        "decideRemotePairing",
        "onRemotePairingState",
        "listRemoteDevices",
        "revokeRemoteDevice",
        "getRemoteControlConfig",
        "setRemoteControlConfig",
    ] as const;
    for (const method of required) {
        if (!isFunction(candidates[method]))
            return null;
    }
    return candidates as RemoteControlPlatformBridge;
}
