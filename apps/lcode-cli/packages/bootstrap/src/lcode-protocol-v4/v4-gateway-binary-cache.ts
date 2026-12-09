import { PROTOCOL_V4_LIMITS, LCODE_ATTACHMENT_FAULT_CODES, LCodeAttachmentFaultError } from "@lcode/shared/lcode-protocol-v4";
import { type V4GatewayState } from "./v4-gateway-state.js";
export function readWorkflowArtifactPayload(gateway: Pick<V4GatewayState, "binaryReadCache" | "binaryReadCacheBytes" | "host" | "now">, params: { sessionId: string; runId: string; artifactId: string; version: number; }): Promise<{ bytes: Uint8Array; mediaType: string; }> {
    const now = gateway.now();
    pruneBinaryReadCache(gateway, now);
    const key = `dwfart\u0000${params.sessionId}\u0000${params.runId}\u0000${params.artifactId}\u0000${params.version}`;
    const cached = gateway.binaryReadCache.get(key);
    if (cached) {
        cached.accessedAt = now;
        return cached.payload;
    }
    const payload = gateway.host.readDynamicWorkflowRunArtifact!(params.sessionId, { runId: params.runId, artifactId: params.artifactId, version: params.version, })
        .then((artifact) => {
        if (artifact === undefined) {
            throw new Error(`fault.workflowRunArtifactRead.notFound: ${params.runId}/${params.artifactId}@${params.version}`);
        }
        const current = gateway.binaryReadCache.get(key);
        if (current) {
            current.bytes = artifact.bytes.byteLength;
            gateway.binaryReadCacheBytes += artifact.bytes.byteLength;
            pruneBinaryReadCache(gateway, gateway.now());
        }
        return { bytes: artifact.bytes, mediaType: artifact.contentType };
    })
        .catch((error: unknown) => {
        deleteBinaryReadCacheEntry(gateway, key);
        throw error;
    });
    gateway.binaryReadCache.set(key, { sessionId: params.sessionId, accessedAt: now, bytes: null, payload, });
    return payload;
}
export function readAttachmentPayload(gateway: Pick<V4GatewayState, "binaryReadCache" | "binaryReadCacheBytes" | "host" | "now">, sessionId: string, ref: string, mime: string, messageId?: string, attachmentIndex?: number, allowGeneric = false): Promise<{ bytes: Uint8Array; mediaType: string; }> {
    const now = gateway.now();
    pruneBinaryReadCache(gateway, now);
    const key = `att\u0000${sessionId}\u0000${messageId ?? "legacy"}\u0000${attachmentIndex ?? -1}\u0000${ref}`;
    const cached = gateway.binaryReadCache.get(key);
    if (cached) {
        cached.accessedAt = now;
        return cached.payload;
    }
    const maxBytes = allowGeneric
        ? PROTOCOL_V4_LIMITS.attachmentPreviewMaxBytes
        : mime.startsWith("video/")
            ? PROTOCOL_V4_LIMITS.attachmentPreviewMaxBytes
            : PROTOCOL_V4_LIMITS.attachmentMaxBytes;
    const payload = gateway.host.readSessionAttachment!(sessionId, {
        ref,
        mime,
        maxBytes,
        ...(messageId ? { messageId } : {}),
        ...(attachmentIndex !== undefined ? { attachmentIndex } : {}),
    })
        .then((result) => {
        const resultMime = result.mediaType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
        if (!allowGeneric &&
            !resultMime.startsWith("image/") &&
            !resultMime.startsWith("video/") &&
            resultMime !== "application/pdf") {
            throw new LCodeAttachmentFaultError(LCODE_ATTACHMENT_FAULT_CODES.previewNotMedia);
        }
        if (result.bytes.byteLength > maxBytes) {
            throw new LCodeAttachmentFaultError(LCODE_ATTACHMENT_FAULT_CODES.previewTooLarge);
        }
        const current = gateway.binaryReadCache.get(key);
        if (current) {
            current.bytes = result.bytes.byteLength;
            gateway.binaryReadCacheBytes += result.bytes.byteLength;
            pruneBinaryReadCache(gateway, gateway.now());
        }
        return result;
    })
        .catch((error) => {
        deleteBinaryReadCacheEntry(gateway, key);
        throw error;
    });
    gateway.binaryReadCache.set(key, { sessionId, accessedAt: now, bytes: null, payload });
    return payload;
}
export function pruneBinaryReadCache(gateway: Pick<V4GatewayState, "binaryReadCache" | "binaryReadCacheBytes" | "now">, now = gateway.now()): void {
    for (const [key, entry] of gateway.binaryReadCache) {
        if (now - entry.accessedAt > PROTOCOL_V4_LIMITS.attachmentReadCacheTtlMs) {
            deleteBinaryReadCacheEntry(gateway, key);
        }
    }
    if (gateway.binaryReadCacheBytes <= PROTOCOL_V4_LIMITS.attachmentReadCacheMaxBytes)
        return;
    const oldest = [...gateway.binaryReadCache.entries()]
        .filter(([, entry]) => entry.bytes !== null)
        .sort((left, right) => left[1].accessedAt - right[1].accessedAt);
    for (const [key] of oldest) {
        deleteBinaryReadCacheEntry(gateway, key);
        if (gateway.binaryReadCacheBytes <= PROTOCOL_V4_LIMITS.attachmentReadCacheMaxBytes)
            break;
    }
}
export function deleteBinaryReadCacheEntry(gateway: Pick<V4GatewayState, "binaryReadCache" | "binaryReadCacheBytes">, key: string): void {
    const entry = gateway.binaryReadCache.get(key);
    if (!entry)
        return;
    gateway.binaryReadCache.delete(key);
    gateway.binaryReadCacheBytes = Math.max(0, gateway.binaryReadCacheBytes - (entry.bytes ?? 0));
}
