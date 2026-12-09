import type { FileSystemErrorCode } from "@lcode/contracts";
import { isFileSystemPortError } from "@lcode/contracts";
import { extractMarkdownArtifactImageRefs } from "@lcode/shared";
import type { AttachmentRef } from "@lcode/shared/lcode-protocol-v4";
import { LCODE_ATTACHMENT_FAULT_CODES, LCodeAttachmentFaultError, readLCodeAttachmentFaultCode } from "@lcode/shared/lcode-protocol-v4";
import { ConversationTopicPublisher } from "./conversation-topic-publisher.js";
function artifactRefBelongsToSession(ref: string, sessionId: string): boolean {
  return ref.startsWith(`lcode-artifact://${encodeURIComponent(sessionId)}/`);
}
const MISSING_ATTACHMENT_FS_CODES = new Set<FileSystemErrorCode>([ "not_found", "is_directory", "not_file", ]);
export function toShareStatFault(error: unknown): unknown {
  if (readLCodeAttachmentFaultCode(error)) return error;
  if (isFileSystemPortError(error) && MISSING_ATTACHMENT_FS_CODES.has(error.code)) {
    return new LCodeAttachmentFaultError(LCODE_ATTACHMENT_FAULT_CODES.shareStatNotFound, { cause: error, });
  }
  return error;
}
export function resolveReadableMediaAttachment(
  publisher: ConversationTopicPublisher,
  sessionId: string,
  ref: string,
  target?: { rowId: number; entityId: string },
  attachmentIndex?: number,
): { attachment: AttachmentRef; messageId?: string; attachmentIndex?: number } | null {
  const isPreviewable = (attachment: AttachmentRef) => {
    const mime = attachment.mime.split(";", 1)[0]?.trim().toLowerCase() ?? "";
    return mime.startsWith("image/") || mime.startsWith("video/") || mime === "application/pdf";
  };
  const matchesRef = (attachment: AttachmentRef) =>
    attachment.ref === ref || attachment.previewRef === ref;
  if (target && attachmentIndex !== undefined) {
    const row = publisher
      .getSnapshot()
      .rows.window.find(
        (candidate) => candidate.rowId === target.rowId && candidate.entityId === target.entityId,
      );
    if (row?.kind !== "userInput") return null;
    const attachment = row.attachments?.[attachmentIndex];
    if (!attachment || !isPreviewable(attachment) || !matchesRef(attachment)) {
      return null;
    }
    const messageId = publisher.getMessageIdForRow(row.rowId);
    return { attachment, attachmentIndex, ...(messageId ? { messageId } : {}), };
  }
  for (const row of publisher.getSnapshot().rows.window) {
    if (row.kind === "userInput") {
      for (const attachment of row.attachments ?? []) {
        if (!isPreviewable(attachment)) continue;
        if ((attachment.previewRef ?? attachment.ref) === ref) return { attachment };
      }
    }
    if (
      row.kind === "assistantText" &&
      artifactRefBelongsToSession(ref, sessionId) &&
      extractMarkdownArtifactImageRefs(row.text).includes(ref)
    ) {
      return {
        attachment: {
          ref,
          fileName: "assistant-image",
          mime: "image/*",
          bytes: 0,
        },
      };
    }
  }
  return null;
}
