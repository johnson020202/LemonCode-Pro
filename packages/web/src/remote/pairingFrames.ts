export type PairingFailureKey = "network" | "timeout" | "auth" | "protocol" | "room-missing" | "expired" | "invalidated" | "stopped" | "revoked" | "busy" | "heartbeat" | "bridge-timeout" | "invalid-link" | "rejected" | "worker-error";
export interface PairingWorkerFrame {
    type: string;
    requestId?: unknown;
    deviceId?: unknown;
    deviceCredential?: unknown;
    reason?: unknown;
    code?: unknown;
    message?: unknown;
}
export function parsePairingControlFrame(raw: unknown): PairingWorkerFrame | null {
    if (typeof raw !== "string") {
        return null;
    }
    try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null) {
            return null;
        }
        const candidate = parsed as Record<string, unknown>;
        if (typeof candidate.type !== "string") {
            return null;
        }
        return { ...candidate, type: candidate.type };
    }
    catch {
        return null;
    }
}
export function describePairingClose(code: number, reason?: string): PairingFailureKey {
    switch (code) {
        case 4001:
            return "heartbeat";
        case 4002:
            return "auth";
        case 4003:
            return "protocol";
        case 4004:
            return "room-missing";
        case 4005:
            return "expired";
        case 4006:
            return "invalidated";
        case 4007:
            return reason === "device revoked" ? "revoked" : "stopped";
        case 4008:
            return "busy";
        default:
            return "network";
    }
}
