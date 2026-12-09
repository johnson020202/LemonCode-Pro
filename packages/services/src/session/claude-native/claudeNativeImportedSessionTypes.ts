import type { LCodePersistedMessage, LCodeTaskPersistStatus } from "@lcode/shared";
export type ClaudeNativeImportSourceProvider = "claude";
export interface ClaudeNativeImportedSessionSource {
  provider: ClaudeNativeImportSourceProvider;
  sessionId: string;
  workspacePath: string;
  sourcePath: string;
  createdAt: number;
  updatedAt: number;
  title?: string;
  model?: string;
  status?: LCodeTaskPersistStatus;
  migrationSource?: "claudeCode";
  messages: LCodePersistedMessage[];
}
