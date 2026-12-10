import assert from "node:assert/strict";
import { test } from "node:test";
import { V4_PRIMARY_PANE_ID } from "../../ui/src/v4/paneLayoutTree.ts";
import { useWorkbenchGroupStore } from "../../ui/src/v4/workbenchGroupStore.ts";

test("reopening the active pane is a no-op and focus/resize keep the session index", () => {
    const state = () => useWorkbenchGroupStore.getState();
    const scope = { workspacePath: "/test/project" };
    const first = { workspaceScope: scope, sessionId: "one" };
    const second = { workspaceScope: scope, sessionId: "two" };
    state().resetWorkbenchGroups();
    state().splitSessionIntoGroup(V4_PRIMARY_PANE_ID, "right", second, first);
    const original = state();
    const group = original.groups[original.activeGroupId];
    let updates = 0;
    const unsub = useWorkbenchGroupStore.subscribe(() => { updates += 1; });
    try {
        state().openSessionFromSidebar(second);
        assert.equal(state(), original);
        assert.equal(updates, 0);
        state().focusPane(group.id, V4_PRIMARY_PANE_ID);
        assert.equal(state().groups[group.id].focusedPaneId, V4_PRIMARY_PANE_ID);
        assert.equal(state().sessionIndex, original.sessionIndex);
        state().setSplitRatio(group.id, group.root.id, 0.66);
        assert.equal(state().groups[group.id].root.ratio, 0.66);
        assert.equal(state().sessionIndex, original.sessionIndex);
        state().closePane(group.id, group.focusedPaneId);
        assert.notEqual(state().sessionIndex, original.sessionIndex);
        assert.equal(state().isSessionGrouped(scope, "two"), false);
    } finally {
        unsub();
        state().resetWorkbenchGroups();
    }
});
