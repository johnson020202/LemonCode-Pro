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
/**
 * 数据通道可自动重试的关闭原因。
 *
 * 远控页面一旦建立过会话，除凭据被吊销外的任何断开都应视为瞬时故障：
 * - `room-missing` / `stopped`：中继在桌面隧道短暂离线时会报 4004/4007，
 *   桌面重连中继后同一房间立即可用，必须重试而不是把页面钉死在“尚未恢复”。
 * - `expired` / `invalidated`：房间在桌面重启后会被续期（见 turbo-engine 的持久化房间），
 *   旧客户端重试即可恢复，不应直接判死。
 * - `bridge-timeout` / `timeout` / `protocol` / `worker-error`：网络抖动或中继重启的典型表现。
 */
export const DATA_SOCKET_RETRY_KEYS: ReadonlySet<PairingFailureKey> = new Set([
    "busy",
    "network",
    "heartbeat",
    "bridge-timeout",
    "timeout",
    "room-missing",
    "stopped",
    "expired",
    "invalidated",
    "protocol",
    "worker-error",
]);
export const DATA_SOCKET_RETRY_DELAY_MS = 2500;
/** 重试退避：前几拍毫秒级抢连，之后稳定在 2.5s，后台冻结醒来后立刻再试。 */
const DATA_SOCKET_RETRY_BACKOFF_MS = [40, 120, 350, 1000, DATA_SOCKET_RETRY_DELAY_MS] as const;
/**
 * 保留常量名以兼容旧调用方；远控数据通道不再设置“放弃期限”：
 * 页面可见期间会一直重试，恢复即接管（4096 帧环形续传保证零丢帧）。
 * 页面不可见时由浏览器节流定时器，等效于暂停，不额外耗电。
 */
export const DATA_SOCKET_RETRY_DEADLINE_MS = Number.POSITIVE_INFINITY;
export function createRetryDelay(): { wait: () => Promise<void>; wake: () => void; cancel: () => void; attempt: () => number; } {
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
        attempt: () => attempt,
    };
}
