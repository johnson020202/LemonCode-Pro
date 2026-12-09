import type { LoadCliMcpFromUserDirectoryRequest, LoadCliMcpFromUserDirectoryResult, McpSyncCandidateListResult, McpSyncExportResult, McpSyncExportedServer, McpSyncImportResult, McpSyncRemoteStatusResult, RemoteSyncWriteAccessResult, SaveCliMcpToUserDirectoryRequest, LCodeAgentMcpServer, LCodeMcpListMode, LCodeMcpListResult } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface IMcpSyncService {
  loadMcpFromUserDirectory(
    request?: LoadCliMcpFromUserDirectoryRequest,
  ): Promise<LoadCliMcpFromUserDirectoryResult>;
  listWorkspaceMcpServerStatuses(params: { workspacePath: string; workspaceIdentity?: string; mcpServers?: LCodeAgentMcpServer[]; mode?: LCodeMcpListMode; }): Promise<LCodeMcpListResult>;
  saveMcpToUserDirectory(payload: SaveCliMcpToUserDirectoryRequest): Promise<void>;
  listLocalUserMcpCandidates(): Promise<McpSyncCandidateListResult>;
  listRemoteUserMcpStatuses(params: { names: string[] }): Promise<McpSyncRemoteStatusResult>;
  exportMcpServers(params: { serverIds: string[] }): Promise<McpSyncExportResult>;
  checkRemoteUserMcpWriteAccess(): Promise<RemoteSyncWriteAccessResult>;
  importMcpServers(params: { servers: McpSyncExportedServer[]; localHomeDir: string; localWorkspacePath?: string; remoteWorkspacePath?: string; overwrite?: false; }): Promise<McpSyncImportResult>;
}
export const IMcpSyncService = createServiceDescriptor<IMcpSyncService>(ServiceChannels.McpSync);
