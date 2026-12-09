export class QueueSendNowError extends Error {
  constructor(readonly reasonCode?: string) {
    super("Queued message could not start");
    this.name = "QueueSendNowError";
  }
}
export function queueSendNowFailureMessageId(error: unknown): string {
  if (!(error instanceof QueueSendNowError)) return "chat.queue.sendNowFailed";
  switch (error.reasonCode) {
    case "fault.command.sessionIdleTimeout":
      return "chat.queue.sendNowWaiting";
    case "guard.queuePromotionBusy":
    case "guard.queueItemReserved":
      return "chat.queue.sendNowBusy";
    case "restoreWarning":
      return "chat.queue.sendNowModelUnavailable";
    case "stale":
      return "chat.queue.sendNowChanged";
    default:
      return "chat.queue.sendNowFailed";
  }
}
