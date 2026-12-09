import { useEffect, useState } from "react";
import type { ConversationSnapshot } from "@lcode/shared/lcode-protocol-v4";
import { logger } from "@/logger.js";
import { pendingCommandRegistry, type PendingCommandEntry } from "@/v4/pendingCommandRegistry.js";
import { isPendingCommandForWorkspace } from "@/v4/pendingCommandWorkspace.js";
import type { SessionDataLayer } from "@/v4/sessionDataLayer.js";
interface UsePendingCommandRecoveryOptions {
    layer: SessionDataLayer;
    sessionId: string | null;
    snapshot: ConversationSnapshot | null;
    status: "connecting" | "live" | "error" | "closed";
    subscriptionId: string | null;
    workspacePath: string;
    workspaceIdentity?: string;
}
export function usePendingCommandRecovery({ layer, sessionId, snapshot, status, subscriptionId, workspacePath, workspaceIdentity, }: UsePendingCommandRecoveryOptions): readonly PendingCommandEntry[] {
    const [version, setVersion] = useState(0);
    useEffect(() => pendingCommandRegistry.subscribe(() => setVersion((current) => current + 1)), []);
    useEffect(() => {
        if (snapshot)
            pendingCommandRegistry.reconcileSnapshot(snapshot);
    }, [snapshot]);
    useEffect(() => {
        if (status !== "live" || subscriptionId === null)
            return;
        const targets: Array<string | null> = sessionId === null ? [null] : [sessionId, null];
        void Promise.all(targets.map((target) => pendingCommandRegistry.reconcileSession(target, (params) => layer.queryCommands(params)))).catch((error) => {
            logger.warn("[v4-pending-command] \u91CD\u8FDE\u5BF9\u8D26\u5931\u8D25\uFF0C\u4FDD\u7559\u8D26\u672C\u7B49\u5F85\u4E0B\u6B21\u8FDE\u63A5", error);
        });
    }, [layer, sessionId, status, subscriptionId]);
    void version;
    const scoped = pendingCommandRegistry.listRecoverable(sessionId);
    const recoverableCreates = pendingCommandRegistry
        .listRecoverable(null)
        .filter((entry) => isPendingCommandForWorkspace(entry, workspacePath, workspaceIdentity));
    return sessionId === null ? recoverableCreates : [...scoped, ...recoverableCreates];
}
