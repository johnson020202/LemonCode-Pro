import type { BackgroundResultOriginMeta, MessagePart, MessageWithParts, TurnInputIntentMetadata } from "@lcode/contracts";
import { conversationInputIntentSchema, workflowLaunchMetaSchema, workflowNotificationMetaSchema, type WorkflowLaunchMeta } from "@lcode/shared/lcode-protocol-v4";
export function workflowLaunchOfMessage(message: MessageWithParts): WorkflowLaunchMeta | null {
    if (message.info.role !== "user")
        return null;
    if (message.info.source !== "workflow_launch")
        return null;
    const metadata = message.info.metadata;
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
        return null;
    const parsed = workflowLaunchMetaSchema.safeParse((metadata as Record<string, unknown>).workflowLaunch);
    return parsed.success ? parsed.data : null;
}
export function inputIntentOfMessage(message: MessageWithParts): TurnInputIntentMetadata | undefined {
    const fullIntent = conversationInputIntentSchema.safeParse(message.info.metadata?.conversationInputIntent);
    if (fullIntent.success) {
        const value = fullIntent.data;
        return {
            sourceCommandId: value.sourceCommandId,
            queueItemId: value.queueItemId,
            clientId: value.clientId,
            kind: value.kind,
            text: value.text,
            ...(value.modelSelection ? { modelSelection: value.modelSelection } : {}),
            ...(value.mode ? { mode: value.mode } : {}),
            ...(value.planEnabled !== undefined ? { planEnabled: value.planEnabled } : {}),
            admissionSeq: value.order.admissionSeq,
            admittedAt: value.admittedAt,
            requestedDelivery: value.delivery.requested,
            admittedDelivery: value.delivery.admitted,
            ...(value.order.queuePosition !== undefined
                ? { queuePosition: value.order.queuePosition }
                : {}),
            ...(value.delivery.fallbackReasonCode
                ? { fallbackReasonCode: value.delivery.fallbackReasonCode }
                : {}),
            ...(value.attachments.length > 0 ? { attachmentRefs: value.attachments } : {}),
            ...(value.provenance ? { provenance: value.provenance } : {}),
        };
    }
    const value = message.info.metadata?.inputIntent;
    if (!value || typeof value !== "object" || Array.isArray(value))
        return undefined;
    const intent = value as Record<string, unknown>;
    if (typeof intent.sourceCommandId !== "string" ||
        typeof intent.queueItemId !== "string" ||
        typeof intent.clientId !== "string" ||
        (intent.kind !== "sendText" && intent.kind !== "sendGoalCommand") ||
        typeof intent.admissionSeq !== "number" ||
        typeof intent.admittedAt !== "number" ||
        (intent.requestedDelivery !== "auto" &&
            intent.requestedDelivery !== "startNow" &&
            intent.requestedDelivery !== "queue" &&
            intent.requestedDelivery !== "guide") ||
        (intent.admittedDelivery !== "startNow" &&
            intent.admittedDelivery !== "queue" &&
            intent.admittedDelivery !== "guide")) {
        return undefined;
    }
    return value as TurnInputIntentMetadata;
}
export function executionKindOfMessage(message: MessageWithParts): "agent" | "controlOnly" | undefined {
    const value = message.info.metadata?.executionKind;
    return value === "agent" || value === "controlOnly" ? value : undefined;
}
export function epilogueStartOfMessage(message: MessageWithParts): number | undefined {
    const value = message.info.metadata?.epilogueStart;
    return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}
export function attachmentMetasOfMessage(parts: readonly MessagePart[]): Array<{ fileName: string; mime: string; bytes: number; ref?: string; }> {
    const fileParts = parts.filter((part): part is Extract<MessagePart, { type: "file"; }> => part.type === "file");
    return fileParts.map((part, index) => {
        const urlIsStableRef = part.url.length > 0 && !part.url.startsWith("data:");
        const basenameFromUrl = urlIsStableRef ? (part.url.split(/[\\/]/).pop() ?? "") : "";
        return {
            fileName: part.filename ?? (basenameFromUrl || `attachment-${index + 1}`),
            mime: part.mime,
            bytes: part.metadata?.sizeBytes ?? 0,
            ...(urlIsStableRef ? { ref: part.url } : {}),
        };
    });
}
export function steerDeliveryOfMessage(message: MessageWithParts): "guide" | "queue" | null {
    if (message.info.role !== "user")
        return null;
    const metadata = (message.info as { metadata?: unknown; }).metadata;
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
        return null;
    const delivery = (metadata as Record<string, unknown>).turnSteerDelivery;
    return delivery === "guide" || delivery === "queue" ? delivery : null;
}
export function backgroundResultOriginMetaOfMessage(message: MessageWithParts): BackgroundResultOriginMeta | undefined {
    const messageMetadata = message.info.metadata;
    const partMetadata = message.parts.find((part) => part.type === "text")?.metadata;
    const candidate = messageMetadata?.originMeta ?? partMetadata?.originMeta;
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
        return undefined;
    const record = candidate as Record<string, unknown>;
    const backgroundSource = record.backgroundSource;
    const workId = typeof record.workId === "string" ? record.workId.trim() : "";
    const title = typeof record.title === "string" ? record.title.trim() : "";
    if ((backgroundSource !== "bash" &&
        backgroundSource !== "subagent" &&
        backgroundSource !== "workflow") ||
        !workId ||
        !title) {
        return undefined;
    }
    const workflowNotification = parseWorkflowNotificationMeta(record.workflowNotification);
    return { backgroundSource, title, workId, ...(workflowNotification ? { workflowNotification } : {}), };
}
function parseWorkflowNotificationMeta(value: unknown): BackgroundResultOriginMeta["workflowNotification"] {
    if (value === undefined || value === null)
        return undefined;
    const parsed = workflowNotificationMetaSchema.safeParse(value);
    return parsed.success ? parsed.data : undefined;
}
