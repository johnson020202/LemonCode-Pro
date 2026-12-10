import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveWebBootstrap } from "../src/webBootstrap.ts";

const location = "https://localhost:8080/?task=task_1";

test("the normal launcher retains a valid task on discovery failure", async () => {
    const result = await resolveWebBootstrap(location, async () => new Response(null, { status: 503 }));
    assert.deepEqual(result, { wsUrl: "wss://localhost:8080/ws", initialTaskId: "task_1" });
});

test("a stalled request aborts and returns the default connection", async () => {
    const hold = setInterval(() => {}, 1000);
    try {
        const result = await resolveWebBootstrap(location, (_url, options) => new Promise((_, reject) => {
            options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
        }), 15);
        assert.deepEqual(result, { wsUrl: "wss://localhost:8080/ws", initialTaskId: "task_1" });
    } finally {
        clearInterval(hold);
    }
});

test("discovery supplies workspace identity without exposing the internal app directory", async () => {
    const fetchInfo = (path) => async () => Response.json({ workspaces: [{ path, workspaceIdentity: "workspace-id" }] });
    assert.deepEqual(await resolveWebBootstrap(location, fetchInfo("C:\\Users\\User\\.lcode\\workspace\\default")), {
        wsUrl: "wss://localhost:8080/ws", initialTaskId: "task_1",
        initialWorkspaceAbsPath: "C:\\Users\\User\\.lcode\\workspace\\default",
        initialWorkspaceIdentity: "workspace-id", initialWorkspacePurpose: "conversation",
    });
    assert.deepEqual(await resolveWebBootstrap(location, fetchInfo("/app/Contents/Resources/runtime")), {
        wsUrl: "wss://localhost:8080/ws", initialTaskId: "task_1",
    });
});

test("invalid task IDs are ignored, explicit remote bypasses discovery", async () => {
    assert.deepEqual(await resolveWebBootstrap("http://localhost/?task=%3Cbad%3E", async () => Response.json({})), {
        wsUrl: "ws://localhost/ws",
    });
    let called = false;
    assert.deepEqual(await resolveWebBootstrap("https://localhost/?remote=abc", async () => { called = true; }), {
        wsUrl: "wss://localhost/ws/remote/abc",
    });
    assert.equal(called, false);
});
