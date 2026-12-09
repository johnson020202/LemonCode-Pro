import { useEffect, useState } from "react";
import type { LCodeTaskMeta } from "@lcode/shared";
import { useLCodeSessionService } from "@/hooks/useLCodeSessionService.js";
import { lcodeSessionSnapshotToTaskMeta } from "@/lib/lcodeSessionProjection.js";
function resolveImmediateActiveTaskSnapshotMeta(previousSnapshotMeta: LCodeTaskMeta | null, taskId: string | null, taskMetaFromLists?: LCodeTaskMeta | null) {
    if (!taskId || taskMetaFromLists) {
        return null;
    }
    return previousSnapshotMeta?.taskId === taskId ? previousSnapshotMeta : null;
}
export function useActiveTaskSnapshotMeta(workspacePath: string, taskId: string | null, preferredRemoteSessionId?: string | null, workspaceIdentity?: string, taskMetaFromLists?: LCodeTaskMeta | null) {
    const lcodeSessionService = useLCodeSessionService(workspacePath, preferredRemoteSessionId, workspaceIdentity);
    const [snapshotMeta, setSnapshotMeta] = useState<LCodeTaskMeta | null>(null);
    useEffect(() => {
        let cancelled = false;
        setSnapshotMeta((currentSnapshotMeta) => resolveImmediateActiveTaskSnapshotMeta(currentSnapshotMeta, taskId, taskMetaFromLists));
        if (!taskId) {
            return () => {
                cancelled = true;
            };
        }
        if (taskMetaFromLists) {
            return () => {
                cancelled = true;
            };
        }
        void lcodeSessionService
            .readSession({ workspacePath, workspaceIdentity, sessionId: taskId, messageLimit: 1, })
            .then((snapshot) => {
            if (cancelled) {
                return;
            }
            setSnapshotMeta(lcodeSessionSnapshotToTaskMeta(snapshot));
        })
            .catch(() => {
            if (cancelled) {
                return;
            }
            setSnapshotMeta(null);
        });
        return () => {
            cancelled = true;
        };
    }, [lcodeSessionService, taskId, taskMetaFromLists, workspaceIdentity, workspacePath]);
    return snapshotMeta;
}
