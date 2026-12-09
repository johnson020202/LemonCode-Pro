import { isAbsolute } from "node:path";
import { type TraceContext, type MessageId } from "@lcode/contracts";
import { LCODE_ATTACHMENT_FAULT_CODES, LCodeAttachmentFaultError } from "@lcode/shared/lcode-protocol-v4";
import type { LCodeApp } from "./types.js";
import type { FileSystemPort, SessionId, SessionStorePort, ToolArtifactStorePort } from "@lcode/contracts";
interface AppAttachmentDeps {
    artifactStore: ToolArtifactStorePort;
    fileSystemPort: FileSystemPort;
    sessionStore: SessionStorePort;
    sessionId: SessionId;
    traceContext: TraceContext;
}
export function createAppAttachmentFacade(input: AppAttachmentDeps): Pick<LCodeApp, "readToolResultArtifact" | "writePromptAttachment" | "readPromptAttachment" | "statPromptAttachment" | "resolvePromptAttachmentPreviewSource"> {
    const { artifactStore, fileSystemPort, sessionStore, sessionId, traceContext } = input;
    const resolvePromptAttachment = async (input: { ref: string; mime: string; messageId?: string; attachmentIndex?: number; }): Promise<{ ref: string; mediaType: string; artifactUri?: string; }> => {
        let ref = input.ref;
        let mediaType = input.mime;
        let artifactUri: string | undefined;
        if (input.messageId && input.attachmentIndex !== undefined) {
            const persistedMessage = await sessionStore.messageWithParts({ sessionID: sessionId, messageID: input.messageId as MessageId, });
            const persistedAttachment = persistedMessage?.parts.filter((part) => part.type === "file")[input.attachmentIndex];
            if (persistedAttachment?.type === "file") {
                mediaType = persistedAttachment.mime;
                artifactUri =
                    persistedAttachment.metadata?.artifactUri ??
                        (persistedAttachment.url.startsWith("lcode-artifact://")
                            ? persistedAttachment.url
                            : undefined);
                ref =
                    artifactUri ??
                        (!persistedAttachment.url.startsWith("data:") ? persistedAttachment.url : input.ref);
            }
        }
        return { ref, mediaType, ...(artifactUri ? { artifactUri } : {}) };
    };
    return {
        readToolResultArtifact: (uri) => artifactStore.readToolResultArtifact({ uri, trace: traceContext }),
        writePromptAttachment: async (input) => {
            const artifact = await artifactStore.writeToolResultArtifact({
                content: `data:${input.mime};base64,${Buffer.from(input.bytes).toString("base64")}`,
                contentType: "text/plain",
                retention: "session",
                sessionId,
                toolCallId: `prompt-attachment-upload-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
                toolName: "prompt-attachment:upload",
                trace: traceContext,
            });
            if (input.mime.startsWith("image/") ||
                input.mime.startsWith("video/") ||
                input.mime.split(";", 1)[0]?.trim().toLowerCase() === "application/pdf") {
                void artifactStore
                    .primeMediaAttachmentPath?.({ bytes: input.bytes, mediaType: input.mime, uri: artifact.uri, })
                    .catch(() => undefined);
            }
            return { ref: artifact.uri };
        },
        readPromptAttachment: async (input) => {
            const { ref, mediaType } = await resolvePromptAttachment(input);
            if (ref.startsWith("lcode-artifact://")) {
                const artifact = await artifactStore.readToolResultArtifact({ uri: ref, trace: traceContext, });
                return decodePromptAttachmentDataUrl(artifact.content, mediaType, input.maxBytes);
            }
            const read = await fileSystemPort.readBinaryFile({ path: ref, maxBytes: input.maxBytes, trace: traceContext, });
            return { bytes: read.content, mediaType };
        },
        statPromptAttachment: async (input) => {
            const { ref, mediaType, artifactUri } = await resolvePromptAttachment(input);
            if (artifactUri) {
                if (!artifactStore.statToolResultArtifact) {
                    throw new LCodeAttachmentFaultError(LCODE_ATTACHMENT_FAULT_CODES.statUnsupported);
                }
                const result = await artifactStore.statToolResultArtifact({ uri: artifactUri, trace: traceContext, });
                return {
                    totalBytes: result.bytes,
                    mediaType: result.contentType || mediaType,
                    ...(result.mtimeMs === undefined ? {} : { mtimeMs: result.mtimeMs }),
                };
            }
            const result = await fileSystemPort.stat({ path: ref, trace: traceContext });
            if (result.kind !== "file") {
                throw new LCodeAttachmentFaultError(LCODE_ATTACHMENT_FAULT_CODES.statNotFile);
            }
            return {
                totalBytes: result.sizeBytes,
                mediaType,
                ...(result.mtimeMs === undefined ? {} : { mtimeMs: result.mtimeMs }),
            };
        },
        resolvePromptAttachmentPreviewSource: async (input) => {
            const resolved = await resolvePromptAttachment(input);
            if (!resolved.mediaType.startsWith("video/"))
                return { kind: "chunked" };
            if (resolved.artifactUri) {
                if (!artifactStore.ensureMediaAttachmentPath)
                    return { kind: "chunked" };
                try {
                    const materialized = await artifactStore.ensureMediaAttachmentPath({ uri: resolved.artifactUri, mediaType: resolved.mediaType, });
                    if (materialized.status === "ready" && materialized.path.trim()) {
                        return {
                            kind: "local_path",
                            path: materialized.path,
                            mediaType: resolved.mediaType,
                        };
                    }
                }
                catch {
                }
                return { kind: "chunked" };
            }
            if (isAbsolute(resolved.ref)) {
                return { kind: "local_path", path: resolved.ref, mediaType: resolved.mediaType, };
            }
            return { kind: "chunked" };
        },
    };
}
function decodePromptAttachmentDataUrl(content: string, fallbackMime: string, maxBytes: number): { bytes: Uint8Array; mediaType: string; } {
    const commaIndex = content.indexOf(",");
    const headerParts = content.slice(0, "data:".length).toLowerCase() === "data:" && commaIndex >= 0
        ? content.slice("data:".length, commaIndex).split(";")
        : [];
    const mediaType = (headerParts.shift()?.trim() || fallbackMime).split(";", 1)[0]!.toLowerCase();
    const payload = commaIndex >= 0 ? content.slice(commaIndex + 1) : "";
    if (headerParts.at(-1)?.trim().toLowerCase() !== "base64" ||
        !/^[A-Za-z0-9+/]*={0,2}$/u.test(payload) ||
        payload.length % 4 !== 0) {
        throw new Error("fault.attachment.previewArtifactInvalid");
    }
    if (!mediaType.startsWith("image/") &&
        !mediaType.startsWith("video/") &&
        mediaType !== "application/pdf") {
        throw new Error("fault.attachment.previewNotMedia");
    }
    const bytes = Buffer.from(payload, "base64");
    if (bytes.byteLength > maxBytes) {
        throw new Error("fault.attachment.previewTooLarge");
    }
    return { bytes, mediaType };
}
