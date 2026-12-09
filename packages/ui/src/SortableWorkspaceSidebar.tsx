import { memo, useCallback, useMemo, type CSSProperties } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { WorkspaceSidebarItem, type SortableBindings } from "./WorkspaceSidebarItem.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import type { RemoteConnectionLogEntry } from "@/hooks/useRemoteConnectionLogs.js";
import type { LCodeTaskMeta } from "@lcode/shared";
export type { SortableBindings };
export { restrictVerticalDragWithinContainer } from "@/lib/restrictVerticalDragWithinContainer.js";
export const SortableWorkspaceSidebarItem = memo(function SortableWorkspaceSidebarItem({ tab, isActiveWorkspace, isExpanded, activateTab, closeTab, onRemoveLocalProject, toggleWorkspaceExpanded, onSelectTask, onStartDraftInWorkspace, taskItems, taskListLoading, taskListHasMore, taskListHasUnread = false, taskListLiveWorkflowCount = 0, workspaceKey, onShowMoreWorkspaceTasks, reconnectingRemoteWorkspaceKeys, remoteWorkspaceErrorByWorkspaceKey, reconnectingRemoteWorkspaceLogsByWorkspaceKey, onReconnectRemoteWorkspace, onOpenFileTree, }: {
    tab: WorkspaceTabState;
    isActiveWorkspace: boolean;
    isExpanded: boolean;
    activateTab: (tabId: string) => void;
    closeTab: (tabId: string) => void;
    onRemoveLocalProject?: (request: import("@lcode/shared").LocalProjectRemoveRequest) => Promise<void>;
    toggleWorkspaceExpanded: (workspacePath: string) => void;
    onSelectTask: (targetWorkspacePath: string, taskId: string, targetWorkspaceIdentity?: string) => void;
    onStartDraftInWorkspace: (targetWorkspacePath: string, targetWorkspaceIdentity?: string) => void;
    taskItems: LCodeTaskMeta[];
    taskListLoading: boolean;
    taskListHasMore: boolean;
    taskListHasUnread?: boolean;
    taskListLiveWorkflowCount?: number;
    workspaceKey: string;
    onShowMoreWorkspaceTasks: (workspaceKey: string) => void;
    reconnectingRemoteWorkspaceKeys: string[];
    remoteWorkspaceErrorByWorkspaceKey: Record<string, string>;
    reconnectingRemoteWorkspaceLogsByWorkspaceKey: Record<string, RemoteConnectionLogEntry[]>;
    onReconnectRemoteWorkspace: (workspaceKey: string) => Promise<void>;
    onOpenFileTree: (target: { workspacePath: string; workspaceName: string; workspaceIdentity?: string; workspaceRemoteSessionId?: string; }) => void;
}) {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tab.id, });
    const transformString = useMemo(() => {
        if (!transform) {
            return undefined;
        }
        return CSS.Transform.toString({ ...transform, scaleX: 1, scaleY: 1, });
    }, [transform?.x, transform?.y]);
    const style = useMemo<CSSProperties>(() => ({ transform: transformString, transition, zIndex: isDragging ? 10 : undefined, opacity: isDragging ? 0 : 1, }), [isDragging, transition, transformString]);
    const sortableBindings = useMemo<SortableBindings>(() => ({ attributes, listeners }), [attributes, listeners]);
    const handleShowMoreTasks = useCallback(() => {
        onShowMoreWorkspaceTasks(workspaceKey);
    }, [onShowMoreWorkspaceTasks, workspaceKey]);
    return (<WorkspaceSidebarItem tab={tab} isActiveWorkspace={isActiveWorkspace} isExpanded={isExpanded} activateTab={activateTab} closeTab={closeTab} onRemoveLocalProject={onRemoveLocalProject} toggleWorkspaceExpanded={toggleWorkspaceExpanded} onSelectTask={onSelectTask} onStartDraftInWorkspace={onStartDraftInWorkspace} taskItems={taskItems} taskListLoading={taskListLoading} taskListHasMore={taskListHasMore} taskListHasUnread={taskListHasUnread} taskListLiveWorkflowCount={taskListLiveWorkflowCount} onShowMoreTasks={handleShowMoreTasks} reconnectingRemoteWorkspaceKeys={reconnectingRemoteWorkspaceKeys} remoteWorkspaceErrorByWorkspaceKey={remoteWorkspaceErrorByWorkspaceKey} reconnectingRemoteWorkspaceLogsByWorkspaceKey={reconnectingRemoteWorkspaceLogsByWorkspaceKey} onReconnectRemoteWorkspace={onReconnectRemoteWorkspace} onOpenFileTree={onOpenFileTree} itemRef={setNodeRef} itemStyle={style} sortableBindings={sortableBindings} isDragging={isDragging}/>);
});
SortableWorkspaceSidebarItem.displayName = "SortableWorkspaceSidebarItem";
