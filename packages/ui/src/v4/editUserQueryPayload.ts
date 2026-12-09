import type { ModelSelection } from "@lcode/shared";
import type { AttachmentRef, ConversationRowTarget } from "@lcode/shared/lcode-protocol-v4";
export interface EditUserQueryPayloadInput {
    target: ConversationRowTarget;
    newText: string;
    attachments?: readonly AttachmentRef[];
    modelSelection: ModelSelection;
    workspaceMode: "preserve" | "rewind";
}
export function buildEditUserQueryPayload({ target, newText, attachments, modelSelection, workspaceMode, }: EditUserQueryPayloadInput) {
    return { target, newText, modelSelection, workspaceMode, ...(attachments ? { attachments: [...attachments] } : {}), };
}
