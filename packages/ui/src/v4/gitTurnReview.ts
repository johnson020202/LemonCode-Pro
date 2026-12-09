import type { GitChangeSourceId } from "@lcode/shared";
import type { TurnHeaderRow } from "@lcode/shared/lcode-protocol-v4";
export interface GitTurnReviewRequest {
  sessionId: string;
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  header: TurnHeaderRow;
  logEpoch: string;
}
export type OpenGitReview = (sourceId?: GitChangeSourceId, turn?: GitTurnReviewRequest) => void;
