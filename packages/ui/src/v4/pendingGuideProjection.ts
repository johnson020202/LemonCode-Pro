import type { QueueItem, QueueState } from "@lcode/shared/lcode-protocol-v4";
interface PendingGuideQueueProjection { pendingGuides: readonly QueueItem[]; visibleQueue: QueueState; }
export function projectPendingGuideQueue(queue: QueueState): PendingGuideQueueProjection {
  const pendingGuides: QueueItem[] = [];
  const visibleItems: QueueItem[] = [];
  for (const item of queue.items) {
    if (item.delivery.admitted === "guide") {
      pendingGuides.push(item);
    } else {
      visibleItems.push(item);
    }
  }
  return { pendingGuides, visibleQueue: visibleItems.length === queue.items.length ? queue : { ...queue, items: visibleItems }, };
}
