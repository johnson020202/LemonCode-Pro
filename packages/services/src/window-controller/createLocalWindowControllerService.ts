import { randomUUID } from "node:crypto";
import { Emitter } from "@lcode/rpc";
import type { LCodeTaskMeta } from "@lcode/shared";
import {
    CONTROLLER_TASKS_INDEX_TOPIC,
    type ControllerResyncParams,
    type ControllerResyncResult,
    type ControllerSubscribeParams,
    type ControllerSubscribeResult,
    type ControllerUnsubscribeParams,
    type WindowHostControllerTaskFrame,
    type WindowHostControllerTaskRow,
    type WindowHostControllerWorkspaceFrame,
} from "@lcode/shared/lcode-protocol-v4";
import type { ILCodeTaskService } from "../session/lcodeTaskService.js";
import type { LCodeTaskListQuery } from "../session/lcodeTaskListTypes.js";
import type {
    IWindowControllerService,
    WindowHostControllerFrame,
    WindowHostControllerMutation,
    WindowHostControllerTaskListItem,
    WindowHostControllerTaskListResult,
} from "./windowController.js";

function mapTaskStatusToLiveStatus(status: LCodeTaskMeta["status"]): WindowHostControllerTaskRow["liveStatus"] {
    if (status === "running") {
        return "running";
    }
    if (status === "error") {
        return "error";
    }
    if (status === "completed") {
        return "completed";
    }
    return "idle";
}

export function createLocalWindowControllerService(options: {
    lcodeTaskService: ILCodeTaskService;
}): IWindowControllerService & { notifyTaskListActivity(): void } {
    const { lcodeTaskService } = options;
    const frameEmitter = new Emitter<WindowHostControllerFrame>();
    const logEpoch = `local-ctrl-${randomUUID()}`;
    const subscriptions = new Map<string, { topic: ControllerSubscribeParams["topic"]; seq: number }>();
    let globalSeq = 0;

    const emitSnapshotForSub = (subscriptionId: string, topic: ControllerSubscribeParams["topic"]): void => {
        const sub = subscriptions.get(subscriptionId);
        if (!sub) {
            return;
        }
        globalSeq += 1;
        sub.seq = globalSeq;
        if (topic === CONTROLLER_TASKS_INDEX_TOPIC) {
            const frame: WindowHostControllerTaskFrame = {
                topic: CONTROLLER_TASKS_INDEX_TOPIC,
                subscriptionId,
                logEpoch,
                fromSeq: 0,
                toSeq: globalSeq,
                sentAt: Date.now(),
                payload: {
                    kind: "snapshot",
                    snapshot: {
                        logEpoch,
                        seq: globalSeq,
                        tasks: [],
                    },
                },
            };
            frameEmitter.fire(frame);
        } else {
            const frame: WindowHostControllerWorkspaceFrame = {
                topic,
                subscriptionId,
                logEpoch,
                fromSeq: 0,
                toSeq: globalSeq,
                sentAt: Date.now(),
                payload: {
                    kind: "snapshot",
                    snapshot: {
                        logEpoch,
                        seq: globalSeq,
                        workspaces: [],
                    },
                },
            };
            frameEmitter.fire(frame);
        }
    };

    const notifyTaskListActivity = (): void => {
        for (const [subscriptionId, sub] of subscriptions) {
            if (sub.topic === CONTROLLER_TASKS_INDEX_TOPIC) {
                emitSnapshotForSub(subscriptionId, sub.topic);
            }
        }
    };

    return {
        notifyTaskListActivity,
        async deleteArchivedTask(params) {
            return lcodeTaskService.deleteArchivedTask({
                taskId: params.address.taskId,
                workspacePath: params.address.workspacePath,
                ...(params.address.workspaceIdentity ? { workspaceIdentity: params.address.workspaceIdentity } : {}),
            });
        },
        async deleteArchivedTasks(params) {
            return lcodeTaskService.deleteArchivedTasks({
                workspacePath: params.address.workspacePath,
                ...(params.address.workspaceIdentity ? { workspaceIdentity: params.address.workspaceIdentity } : {}),
                taskIds: params.taskIds,
            });
        },
        async listTaskList(query: LCodeTaskListQuery): Promise<WindowHostControllerTaskListResult> {
            const result = await lcodeTaskService.listTaskList(query);
            const items: WindowHostControllerTaskListItem[] = result.items.map((item) => ({
                ...item,
                sourceAvailability: "online" as const,
                liveStatus: mapTaskStatusToLiveStatus(item.status),
            }));
            return {
                ...result,
                items,
            };
        },
        async mutateTask(params: {
            address: { workspacePath: string; workspaceIdentity?: string; taskId: string };
            mutation: WindowHostControllerMutation;
        }): Promise<LCodeTaskMeta | null> {
            const target = {
                taskId: params.address.taskId,
                workspacePath: params.address.workspacePath,
                ...(params.address.workspaceIdentity ? { workspaceIdentity: params.address.workspaceIdentity } : {}),
            };
            const { mutation } = params;
            let result: LCodeTaskMeta | null = null;
            switch (mutation.kind) {
                case "pin":
                    result = await lcodeTaskService.setTaskPinned({ ...target, pinned: mutation.pinned });
                    break;
                case "archive":
                    result = mutation.archived
                        ? await lcodeTaskService.archiveTask(target)
                        : await lcodeTaskService.unarchiveTask(target);
                    break;
                case "delete":
                    await lcodeTaskService.deleteTask(target);
                    result = null;
                    break;
                case "delete-archived":
                    await lcodeTaskService.deleteArchivedTask(target);
                    result = null;
                    break;
                case "mark-read":
                    result = await lcodeTaskService.setTaskUnread({
                        ...target,
                        unread: false,
                        ...(mutation.expectedUnreadAt !== undefined ? { expectedUnreadAt: mutation.expectedUnreadAt } : {}),
                    });
                    break;
                case "mark-unread":
                    result = await lcodeTaskService.setTaskUnread({ ...target, unread: true });
                    break;
                case "open":
                case "resume":
                    result = await lcodeTaskService.getTaskMeta(target);
                    break;
            }
            notifyTaskListActivity();
            return result;
        },
        async subscribeControllerV4(params: ControllerSubscribeParams): Promise<ControllerSubscribeResult> {
            const subscriptionId = `sub-${randomUUID()}`;
            subscriptions.set(subscriptionId, { topic: params.topic, seq: globalSeq });
            queueMicrotask(() => emitSnapshotForSub(subscriptionId, params.topic));
            return {
                ack: {
                    subscriptionId,
                    topic: params.topic,
                    logEpoch,
                    seq: globalSeq,
                    deliveryMode: "snapshot",
                },
            };
        },
        async resyncControllerV4(params: ControllerResyncParams): Promise<ControllerResyncResult> {
            const sub = subscriptions.get(params.subscriptionId);
            const topic = sub?.topic ?? CONTROLLER_TASKS_INDEX_TOPIC;
            if (!sub) {
                subscriptions.set(params.subscriptionId, { topic, seq: globalSeq });
            }
            queueMicrotask(() => emitSnapshotForSub(params.subscriptionId, topic));
            return {
                ack: {
                    subscriptionId: params.subscriptionId,
                    topic,
                    logEpoch,
                    seq: globalSeq,
                    deliveryMode: "snapshot",
                },
            };
        },
        async unsubscribeControllerV4(params: ControllerUnsubscribeParams): Promise<void> {
            subscriptions.delete(params.subscriptionId);
        },
        onDynamicControllerFrame() {
            return frameEmitter.event;
        },
    };
}
