import { closestCenter, DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent, type Modifier } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { memo, useCallback, useMemo, useRef, useState, type CSSProperties } from "react";
import { TID_V4_QUEUE, TID_V4_QUEUE_ITEM, TID_V4_QUEUE_ITEM_DELETE, TID_V4_QUEUE_ITEM_EDIT, TID_V4_QUEUE_ITEM_SEND_NOW, TID_V4_QUEUE_PAUSED_BANNER, TID_V4_QUEUE_RESUME, testId } from "@lcode/shared";
import type { QueueState } from "@lcode/shared/lcode-protocol-v4";
import { ArrowUpFromLine, GripVertical, LoaderCircle, PencilIcon, Trash2Icon } from "lucide-react";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { runUserActionAsync } from "@/lib/userActionTelemetry.js";
import { queueSendNowFailureMessageId } from "./queueSendNowFailure.js";
interface ConversationQueuePanelProps {
    queue: QueueState;
    onDeleteItem?: (queueItemId: string) => void;
    onEditItem?: (queueItemId: string) => Promise<void> | void;
    pendingEditQueueItemId?: string | null;
    onSendNow?: (queueItemId: string) => Promise<void> | void;
    onMoveItem?: (queueItemId: string, beforeQueueItemId: string | null) => void;
    onResume?: () => Promise<void> | void;
}
type QueueItem = QueueState["items"][number];
interface V4QueueReorderAnchor { beforeQueueItemId: string | null; queueItemId: string; }
function resolveV4QueueReorderAnchor(items: readonly QueueItem[], activeQueueItemId: string, overQueueItemId: string): V4QueueReorderAnchor | null {
    if (activeQueueItemId === overQueueItemId) {
        return null;
    }
    const fromIndex = items.findIndex((item) => item.queueItemId === activeQueueItemId);
    const overIndex = items.findIndex((item) => item.queueItemId === overQueueItemId);
    if (fromIndex < 0 || overIndex < 0) {
        return null;
    }
    if (fromIndex < overIndex) {
        const itemsAfterRemoval = items.filter((item) => item.queueItemId !== activeQueueItemId);
        const overIndexAfterRemoval = itemsAfterRemoval.findIndex((item) => item.queueItemId === overQueueItemId);
        const nextItem = itemsAfterRemoval[overIndexAfterRemoval + 1];
        return { beforeQueueItemId: nextItem?.queueItemId ?? null, queueItemId: activeQueueItemId, };
    }
    return { beforeQueueItemId: overQueueItemId, queueItemId: activeQueueItemId, };
}
const restrictQueueDragToPanel: Modifier = ({ transform, draggingNodeRect, activeNodeRect, containerNodeRect, windowRect, }) => {
    const nodeRect = draggingNodeRect ?? activeNodeRect;
    const boundaryRect = containerNodeRect ?? windowRect;
    if (!nodeRect || !boundaryRect) {
        return { ...transform, x: 0, };
    }
    const minY = boundaryRect.top - nodeRect.top;
    const maxY = boundaryRect.bottom - nodeRect.bottom;
    return { ...transform, x: 0, y: Math.min(Math.max(transform.y, minY), maxY), };
};
interface QueueRowProps {
    item: QueueItem;
    index: number;
    intl: ReturnType<typeof useLCodeIntl>["intl"];
    sortable: boolean;
    onDeleteItem?: (queueItemId: string) => void;
    onEditItem?: (queueItemId: string) => Promise<void> | void;
    editPending: boolean;
    onSendNow?: (queueItemId: string) => Promise<void> | void;
}
const QueueRow = memo(function QueueRow({ item, index, intl, sortable, onDeleteItem, onEditItem, onSendNow, editPending, }: QueueRowProps) {
    const [sendPending, setSendPending] = useState(false);
    const [sendFailureMessageId, setSendFailureMessageId] = useState<string | null>(null);
    const sendPendingRef = useRef(false);
    const dispatchLocked = item.dispatch.state !== "queued";
    const rowLocked = dispatchLocked || editPending || sendPending;
    const handleSendNow = async () => {
        if (!onSendNow || sendPendingRef.current || rowLocked)
            return;
        sendPendingRef.current = true;
        setSendPending(true);
        setSendFailureMessageId(null);
        try {
            await runUserActionAsync({
                input: { featureId: "conversation.queue.item", action: "send_now", trigger: "button" },
                operation: () => Promise.resolve(onSendNow(item.queueItemId)),
                completed: { resultSource: "authority_ack" },
                failureStage: "queue_send_now",
            });
        }
        catch (error) {
            setSendFailureMessageId(queueSendNowFailureMessageId(error));
        }
        finally {
            sendPendingRef.current = false;
            setSendPending(false);
        }
    };
    const isCompact = item.kind === "compact";
    const { attributes, isDragging, listeners, setActivatorNodeRef, setNodeRef, transform, transition, } = useSortable({ disabled: !sortable || rowLocked, id: item.queueItemId, });
    const style = useMemo<CSSProperties>(() => ({
        transform: CSS.Transform.toString(transform
            ? { ...transform, scaleX: 1, scaleY: 1, }
            : null),
        transition,
        zIndex: isDragging ? 10 : undefined,
    }), [isDragging, transition, transform]);
    return (<li ref={setNodeRef} data-testid={testId(TID_V4_QUEUE_ITEM, item.queueItemId)} data-queue-item-id={item.queueItemId} data-index={index} data-kind={item.kind} data-dispatch-state={item.dispatch.state} data-edit-pending={editPending ? "true" : "false"} className={cn("relative flex flex-wrap items-center gap-2 rounded-xl px-1.5 py-1 pr-1 transition-colors hover:bg-hover/30", isDragging ? "bg-hover/40 shadow-sm" : null, editPending ? "opacity-60" : null)} style={style}>
      <ControlHintTooltip title={intl.formatMessage({ id: "chat.queue.drag" })}>
        <Button ref={setActivatorNodeRef} type="button" variant="ghost" size="icon-md" data-v4-queue-drag-handle="true" data-queue-item-id={item.queueItemId} aria-label={intl.formatMessage({ id: "chat.queue.drag" })} className="shrink-0 cursor-grab touch-none text-foreground-subtlest active:cursor-grabbing" disabled={rowLocked} {...attributes} {...listeners}>
          <GripVertical className="size-4"/>
        </Button>
      </ControlHintTooltip>
      <span className={cn("flex min-w-0 flex-1 items-center gap-2 truncate text-ui-base text-foreground", isCompact ? "font-mono" : null)} title={item.text}>
        <span className="truncate">{isCompact ? "/compact" : item.text}</span>
      </span>
      {onSendNow ? (<Button type="button" variant="secondary" size="default" data-icon="inline-start" data-testid={testId(TID_V4_QUEUE_ITEM_SEND_NOW, item.queueItemId)} data-queue-item-id={item.queueItemId} disabled={rowLocked} aria-busy={sendPending} onClick={() => void handleSendNow()}>
          {sendPending ? (<LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none"/>) : (<ArrowUpFromLine className="size-3.5"/>)}
          {intl.formatMessage({
                id: sendPending
                    ? "chat.queue.sendingNow"
                    : isCompact
                        ? "chat.queue.runNow"
                        : "chat.queue.sendNow",
            })}
        </Button>) : null}
      {onEditItem && !isCompact ? (<ControlHintTooltip title={intl.formatMessage({ id: "chat.queue.edit" })}>
          <Button type="button" variant="ghost" size="icon-md" data-testid={testId(TID_V4_QUEUE_ITEM_EDIT, item.queueItemId)} data-queue-item-id={item.queueItemId} aria-label={intl.formatMessage({ id: "chat.queue.edit" })} disabled={rowLocked} onClick={() => void onEditItem(item.queueItemId)}>
            <PencilIcon className="size-4"/>
          </Button>
        </ControlHintTooltip>) : null}
      {onDeleteItem ? (<ControlHintTooltip title={intl.formatMessage({ id: "chat.queue.remove" })}>
          <Button type="button" variant="ghost" size="icon-md" data-testid={testId(TID_V4_QUEUE_ITEM_DELETE, item.queueItemId)} data-queue-item-id={item.queueItemId} aria-label={intl.formatMessage({ id: "chat.queue.remove" })} disabled={rowLocked} onClick={() => onDeleteItem(item.queueItemId)}>
            <Trash2Icon className="size-4"/>
          </Button>
        </ControlHintTooltip>) : null}
      {sendFailureMessageId ? (<span role="alert" className="w-full px-2 text-ui-sm text-destructive">
          {intl.formatMessage({ id: sendFailureMessageId })}
        </span>) : null}
    </li>);
});
function ConversationQueuePanelImpl({ queue, onDeleteItem, onEditItem, pendingEditQueueItemId = null, onSendNow, onMoveItem, onResume, }: ConversationQueuePanelProps) {
    const { intl } = useLCodeIntl();
    const [resumePending, setResumePending] = useState(false);
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 }, }));
    const itemIds = useMemo(() => queue.items.map((item) => item.queueItemId), [queue.items]);
    const handleDragEnd = useCallback((event: DragEndEvent) => {
        const overId = event.over?.id;
        if (!overId)
            return;
        const anchor = resolveV4QueueReorderAnchor(queue.items, String(event.active.id), String(overId));
        if (!anchor)
            return;
        onMoveItem?.(anchor.queueItemId, anchor.beforeQueueItemId);
    }, [onMoveItem, queue.items]);
    const handleResume = useCallback(async () => {
        if (!onResume || resumePending)
            return;
        setResumePending(true);
        try {
            await runUserActionAsync({
                input: { featureId: "conversation.queue.policy", action: "resume", trigger: "button" },
                operation: () => Promise.resolve(onResume()),
                completed: { resultSource: "authority_ack" },
                failureStage: "queue_resume",
            });
        }
        finally {
            setResumePending(false);
        }
    }, [onResume, resumePending]);
    if (queue.items.length === 0)
        return null;
    return (<div data-testid={TID_V4_QUEUE} data-queue-count={queue.items.length} data-queue-auto-drain={queue.autoDrain ? "true" : "false"} className={cn("relative z-0 w-full overflow-hidden rounded-t-2xl border border-border bg-surface p-1 backdrop-blur-md", "-mb-7 pb-7")}>
      {!queue.autoDrain ? (<div data-testid={TID_V4_QUEUE_PAUSED_BANNER} className="mb-1 flex min-h-10 items-center gap-3 rounded-xl border border-border/70 bg-surface-raised px-3 py-2 text-ui-base text-foreground">
          <span className="min-w-0 flex-1">
            {intl.formatMessage({
                id: queue.pauseReason === "stopped"
                    ? "chat.queue.paused.stopped"
                    : queue.pauseReason === "error"
                        ? "chat.queue.paused.error"
                        : "chat.queue.paused.generic",
            })}
          </span>
          {onResume ? (<Button type="button" variant="ghost" size="sm" data-testid={TID_V4_QUEUE_RESUME} aria-label={intl.formatMessage({ id: "chat.queue.resume.description" })} disabled={resumePending} className="shrink-0 text-foreground-subtle hover:text-foreground" onClick={() => void handleResume()}>
              {intl.formatMessage({ id: "chat.queue.resume" })}
            </Button>) : null}
        </div>) : null}
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictQueueDragToPanel]} onDragEnd={handleDragEnd}>
        <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
          <ul className="space-y-0.5">
            {queue.items.map((item, index) => (<QueueRow key={item.queueItemId} item={item} index={index} intl={intl} sortable={Boolean(onMoveItem)} onDeleteItem={onDeleteItem} onEditItem={onEditItem} onSendNow={onSendNow} editPending={pendingEditQueueItemId === item.queueItemId}/>))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>);
}
export const ConversationQueuePanel = memo(ConversationQueuePanelImpl);
