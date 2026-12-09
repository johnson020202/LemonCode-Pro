export interface DynamicWorkflowRunPendingQuestion {
  qid: string;
  actor: string;
  actorName?: string;
  question: string;
  context?: string;
  askedAt: number;
}
export type DynamicWorkflowResolveQuestionRefusalReason = | "unknown_question" | "already_resolved" | "run_not_in_flight";
export type DynamicWorkflowResolveQuestionResult =
  | { ok: true; qid: string }
  | { ok: false; reason: DynamicWorkflowResolveQuestionRefusalReason; message: string };
