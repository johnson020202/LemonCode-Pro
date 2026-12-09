export const LCODE_ATTACHMENT_FAULT_CODES = {
  statUnsupported: "fault.attachment.statUnsupported",
  readUnsupported: "fault.attachment.readUnsupported",
  statNotFile: "fault.attachment.statNotFile",
  shareStatNotAuthorized: "fault.attachment.shareStatNotAuthorized",
  shareReadNotAuthorized: "fault.attachment.shareReadNotAuthorized",
  shareStatConnectionUntrusted: "fault.attachment.shareStatConnectionUntrusted",
  shareReadConnectionUntrusted: "fault.attachment.shareReadConnectionUntrusted",
  shareStatNotFound: "fault.attachment.shareStatNotFound",
  shareStatTooLarge: "fault.attachment.shareStatTooLarge",
  previewTooLarge: "fault.attachment.previewTooLarge",
  previewNotMedia: "fault.attachment.previewNotMedia",
} as const;
export type LCodeAttachmentFaultCode = (typeof LCODE_ATTACHMENT_FAULT_CODES)[keyof typeof LCODE_ATTACHMENT_FAULT_CODES];
const KNOWN_FAULT_CODES = new Set<string>(Object.values(LCODE_ATTACHMENT_FAULT_CODES));
export function isLCodeAttachmentFaultCode(value: unknown): value is LCodeAttachmentFaultCode {
  return typeof value === "string" && KNOWN_FAULT_CODES.has(value);
}
export class LCodeAttachmentFaultError extends Error {
  readonly code: LCodeAttachmentFaultCode;
  constructor(code: LCodeAttachmentFaultCode, options?: { cause?: unknown; message?: string }) {
    super(
      options?.message ?? code,
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "LCodeAttachmentFaultError";
    this.code = code;
  }
}
export function readLCodeAttachmentFaultCode(error: unknown): LCodeAttachmentFaultCode | undefined {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as { code?: unknown; data?: unknown };
  if (isLCodeAttachmentFaultCode(candidate.code)) return candidate.code;
  if (candidate.data && typeof candidate.data === "object") {
    const data = candidate.data as { code?: unknown };
    if (isLCodeAttachmentFaultCode(data.code)) return data.code;
  }
  if (error instanceof Error && isLCodeAttachmentFaultCode(error.message)) return error.message;
  return undefined;
}
