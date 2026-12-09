import type { DragEventHandler } from "react";
import type { SessionReferenceDragPayload } from "@/v4/sessionReferenceDragDrop.js";
export interface ConversationDropTargetController {
    active: boolean;
    kind: "attachment" | "workspace" | "session-reference" | null;
    phase?: "candidate" | "armed";
    sessionReferenceTitle?: string;
    onDragOver: DragEventHandler<HTMLElement>;
    onDragLeave: DragEventHandler<HTMLElement>;
    onDrop: DragEventHandler<HTMLElement>;
    onPointerDragMove?: (payload: SessionReferenceDragPayload, clientX: number, clientY: number) => void;
    onPointerDragLeave?: (payload: SessionReferenceDragPayload) => void;
    onPointerDrop?: (payload: SessionReferenceDragPayload, clientX: number, clientY: number) => boolean;
}
