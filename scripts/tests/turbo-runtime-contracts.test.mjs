import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { loadNodePtyModule } from "../../packages/services/src/terminal/terminalProcess.ts";
import { createLocalWindowControllerService } from "../../packages/services/src/window-controller/createLocalWindowControllerService.ts";
import {
    CONTROLLER_TASKS_INDEX_TOPIC,
    CONTROLLER_WORKSPACES_TOPIC,
    controllerSubscribeResultSchema,
    controllerResyncResultSchema,
    windowHostControllerTaskFrameSchema,
    windowHostControllerWorkspaceFrameSchema,
} from "../../packages/shared/src/lcode-protocol-v4/index.ts";

test("Turbo PTY updates its readonly PID and writes UTF-8 in order before and after connection", async (t) => {
    const previousPort = process.env.LCODE_TURBO_PORT;
    process.env.LCODE_TURBO_PORT = "31230";
    t.after(() => {
        if (previousPort === undefined) delete process.env.LCODE_TURBO_PORT;
        else process.env.LCODE_TURBO_PORT = previousPort;
    });
    const sent = [];
    let socket;
    class TestSocket extends EventTarget {
        static OPEN = 1;
        readyState = 0;
        constructor() { super(); socket = this; }
        send(data) { sent.push(data); }
    }
    t.mock.method(globalThis, "fetch", async () => Response.json({ id: "pty", pid: 19 }));
    const previousWebSocket = globalThis.WebSocket;
    globalThis.WebSocket = TestSocket;
    t.after(() => { globalThis.WebSocket = previousWebSocket; });
    const pty = (await loadNodePtyModule()).spawn("test-shell", [], {});
    assert.equal(pty.pid, 1);
    pty.write(Buffer.from("你好"));
    await setImmediate();
    assert.equal(pty.pid, 19);
    socket.readyState = TestSocket.OPEN;
    socket.dispatchEvent(new Event("open"));
    pty.write("there");
    assert.deepEqual(sent, ["你好", "there"]);
});

test("local window controller emits schema-valid task/workspace frames and resync acknowledgments", async () => {
    const controller = createLocalWindowControllerService({ lcodeTaskService: {} });
    const frames = [];
    const disposable = controller.onDynamicControllerFrame()((frame) => frames.push(frame));
    try {
        const task = controllerSubscribeResultSchema.parse(await controller.subscribeControllerV4({ topic: CONTROLLER_TASKS_INDEX_TOPIC }));
        controllerSubscribeResultSchema.parse(await controller.subscribeControllerV4({ topic: CONTROLLER_WORKSPACES_TOPIC }));
        assert.equal(task.ack.mode, "snapshot");
        assert.equal(frames.length, 2);
        const taskFrame = windowHostControllerTaskFrameSchema.parse(frames[0]);
        assert.equal(taskFrame.subscriptionId, task.ack.subscriptionId);
        windowHostControllerWorkspaceFrameSchema.parse(frames[1]);
        const resync = controllerResyncResultSchema.parse(await controller.resyncControllerV4({ subscriptionId: task.ack.subscriptionId, base: null }));
        assert.deepEqual(resync.ack, task.ack);
        assert.ok(windowHostControllerTaskFrameSchema.parse(frames[2]).toSeq > taskFrame.toSeq);
        await controller.unsubscribeControllerV4({ subscriptionId: task.ack.subscriptionId });
        controller.notifyTaskListActivity();
        assert.equal(frames.length, 3);
    } finally {
        disposable.dispose();
    }
});
