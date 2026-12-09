import type { LCodePromptAttachment } from "@lcode/shared";
import type { AttachmentRef, V4AttachmentPutParams, V4AttachmentPutResult } from "@lcode/shared/lcode-protocol-v4";
import { logger } from "@/logger.js";
import type { AttachmentUploadOptions } from "@/v4/attachmentUploadTransaction.js";
export type AttachmentPutFn = (params: V4AttachmentPutParams, options?: AttachmentUploadOptions) => Promise<V4AttachmentPutResult>;
function encodeTextToBase64(text: string): string {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    const chunkSize = 32768;
    for (let index = 0; index < bytes.length; index += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }
    return btoa(binary);
}
function base64ByteLength(dataBase64: string): number {
    const padding = dataBase64.endsWith("==") ? 2 : dataBase64.endsWith("=") ? 1 : 0;
    return Math.floor((dataBase64.length * 3) / 4) - padding;
}
export async function uploadComposerAttachment(put: AttachmentPutFn, target: string | { draftId: string; }, attachment: LCodePromptAttachment, options?: AttachmentUploadOptions): Promise<AttachmentRef | null> {
    const fileName = attachment.filename;
    const mime = attachment.mimeType;
    const sizeBytes = "sizeBytes" in attachment && typeof attachment.sizeBytes === "number"
        ? attachment.sizeBytes
        : undefined;
    if (attachment.localPath) {
        return { ref: attachment.localPath, fileName, mime, bytes: sizeBytes ?? 0, };
    }
    const dataBase64 = "dataBase64" in attachment && attachment.dataBase64
        ? attachment.dataBase64
        : "textContent" in attachment && attachment.textContent !== undefined
            ? encodeTextToBase64(attachment.textContent)
            : null;
    if (dataBase64 === null) {
        logger.warn(`[v4-composer] 附件无内容可发（无 localPath/dataBase64/textContent），已丢弃: ${fileName}`);
        return null;
    }
    const { ref } = await put({ ...(typeof target === "string" ? { sessionId: target } : target), fileName, mime, dataBase64, }, options);
    return { ref, fileName, mime, bytes: sizeBytes ?? base64ByteLength(dataBase64), };
}
