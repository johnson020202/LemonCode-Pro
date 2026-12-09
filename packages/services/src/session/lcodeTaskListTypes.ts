import type { WorkspacePurpose, LCodeTaskMeta } from "@lcode/shared";
export type LCodeTaskListKind = "pinned" | "archived" | "timeline" | "active";
export type LCodeTaskListSortBy = "created" | "updated";
export interface LCodeTaskListWorkspaceScope { workspacePath: string; workspaceIdentity?: string; workspacePurpose?: WorkspacePurpose; }
export interface LCodeTaskListQuery {
  kind: LCodeTaskListKind;
  workspaceScopes: LCodeTaskListWorkspaceScope[];
  sortBy: LCodeTaskListSortBy;
  search?: string;
  limit?: number;
}
export type LCodeTaskListItem = LCodeTaskMeta & { searchSnippet?: string; searchSnippets?: string[]; };
export interface LCodeTaskListResult { items: LCodeTaskListItem[]; total: number; hasMore: boolean; }
export type LCodeTaskGroupColor = | "gray" | "red" | "orange" | "yellow" | "green" | "blue" | "purple";
export interface LCodeTaskGroup { id: string; title: string; color: LCodeTaskGroupColor; createdAt: number; updatedAt: number; }
export interface LCodeGroupedTaskRef { workspacePath: string; workspaceIdentity?: string; taskId: string; }
export type LCodeGroupedTaskViewTopLevelNodeRef = | { type: "group"; groupId: string } | { type: "task"; task: LCodeGroupedTaskRef };
export type LCodeGroupedTaskViewNode =
  | { type: "group"; group: LCodeTaskGroup; tasks: LCodeTaskListItem[]; sortOrder?: number; }
  | { type: "task"; task: LCodeTaskListItem; sortOrder?: number; };
export interface LCodeGroupedTaskView { nodes: LCodeGroupedTaskViewNode[]; }
export interface LCodeGroupedTaskViewQuery { workspaceScopes: LCodeTaskListWorkspaceScope[]; includeAllWorkspaces?: boolean; }
export interface LCodeGroupedTaskViewStructureMember {
  groupId: string;
  workspaceKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
  sortOrder: number | null;
  addedAt: number;
}
export type LCodeGroupedTaskViewStructureTopOrder =
  | { type: "group"; groupId: string; sortOrder: number }
  | { type: "task"; workspaceKey: string; taskId: string; sortOrder: number };
export interface LCodeGroupedTaskViewStructure {
  groups: LCodeTaskGroup[];
  members: LCodeGroupedTaskViewStructureMember[];
  topLevelOrders: LCodeGroupedTaskViewStructureTopOrder[];
}
export interface LCodeGroupedTaskViewOrderInput {
  workspaceScopes: LCodeTaskListWorkspaceScope[];
  topLevelNodes: LCodeGroupedTaskViewTopLevelNodeRef[];
  groups: Array<{ groupId: string; taskRefs: LCodeGroupedTaskRef[]; }>;
}
export interface LCodeWorkspaceEventSubscriptionParams { workspacePath: string; workspaceIdentity?: string; }
