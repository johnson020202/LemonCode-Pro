import { clearStoredPairingCredential } from "./pairingCredentialStore.js";
import type { PairingFailureKey } from "./pairingFrames.js";
export const CREDENTIAL_DEATH_KEYS: ReadonlySet<PairingFailureKey> = new Set(["auth", "revoked"]);
export function retirePairingCredentialOnFailure(key: PairingFailureKey, roomId: string, credential: string): boolean {
    if (!CREDENTIAL_DEATH_KEYS.has(key))
        return false;
    clearStoredPairingCredential(key === "revoked" ? undefined : roomId, credential);
    return true;
}
export function shouldFallbackToPairingCapability(params: { key: PairingFailureKey; storedRoomId: string; routeRoomId: string; hasCapability: boolean; }): boolean {
    return (params.key === "auth" && params.hasCapability && params.storedRoomId !== params.routeRoomId);
}
export const DATA_SOCKET_RETRY_KEYS: ReadonlySet<PairingFailureKey> = new Set([ "busy", "network", "heartbeat", ]);
export const DATA_SOCKET_RETRY_DELAY_MS = 2500;
const DATA_SOCKET_RETRY_BACKOFF_MS = [40, 120, 350, 1000, DATA_SOCKET_RETRY_DELAY_MS] as const;
export const DATA_SOCKET_RETRY_DEADLINE_MS = 180000;
export function createRetryDelay(): { wait: () => Promise<void>; wake: () => void; cancel: () => void; } {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let finish: (() => void) | undefined;
    let cancelled = false;
    let attempt = 0;
    return {
        wait: () => new Promise<void>((resolve) => {
            if (cancelled) {
                resolve();
                return;
            }
            const delayMs = DATA_SOCKET_RETRY_BACKOFF_MS[Math.min(attempt, DATA_SOCKET_RETRY_BACKOFF_MS.length - 1)] ?? DATA_SOCKET_RETRY_DELAY_MS;
            attempt += 1;
            finish = () => {
                if (timeout !== undefined)
                    clearTimeout(timeout);
                timeout = undefined;
                finish = undefined;
                resolve();
            };
            timeout = setTimeout(() => finish?.(), delayMs);
        }),
        wake: () => finish?.(),
        cancel: () => {
            cancelled = true;
            finish?.();
        },
    };
}
