import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export const PROJECT_MEMORY_PREVIEW_LIMIT_EXCEEDED_ERROR_CODE =
  "PROJECT_MEMORY_PREVIEW_LIMIT_EXCEEDED";
export const PROJECT_MEMORY_FILE_CHANGED_ERROR_CODE = "PROJECT_MEMORY_FILE_CHANGED";
export interface ProjectMemoryFileSummary { name: string; path: string; kind: "index" | "item"; size: number; updatedAt: number; }
export interface ProjectMemoryWorkspaceSummary { id: string; label: string; updatedAt: number; files: ProjectMemoryFileSummary[]; }
export interface IMemoryService {
  listProjectMemories(): Promise<ProjectMemoryWorkspaceSummary[]>;
  readProjectMemoryFile(params: { workspaceId: string; fileName: string; }): Promise<{ content: string; updatedAt: number }>;
}
export const IMemoryService = createServiceDescriptor<IMemoryService>(ServiceChannels.Memory);
