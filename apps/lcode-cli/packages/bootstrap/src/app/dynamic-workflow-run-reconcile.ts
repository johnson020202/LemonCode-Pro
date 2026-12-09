import type { Logger } from "@lcode/contracts";
import type { JournalStorePort, RunRecord, WorkflowErrorJson } from "@lcode/dynamic-workflow";
import { supportsNonTerminalRunQuery } from "./dynamic-workflow-run-journal.js";
import { INTERRUPTED_FAILURE_CODE, TERMINAL_RUN_STATUSES } from "./dynamic-workflow-run-observation.js";
interface DynamicWorkflowOrphanReconcileDeps { journal: JournalStorePort; parentSessionId: string; logger?: Logger; }
function interruptedRunFailure(runId: string): WorkflowErrorJson {
  return { code: INTERRUPTED_FAILURE_CODE, message: `dynamic workflow run ${runId} was interrupted: the owning process exited before the run settled`, };
}
export function reconcileOrphanRuns(deps: DynamicWorkflowOrphanReconcileDeps): void {
  const { journal, logger, parentSessionId } = deps;
  if (!supportsNonTerminalRunQuery(journal)) {
    logger?.warn?.("Dynamic workflow orphan run reconciliation skipped", { event: "dynamic_workflow.run.reconcile_skipped", module: "bootstrap.app", reason: "journal_missing_list_non_terminal_runs", });
    return;
  }
  let orphans: RunRecord[];
  try {
    orphans = journal.listNonTerminalRuns(parentSessionId);
  } catch (error) {
    logger?.warn?.("Dynamic workflow orphan run query failed", {
      errorMessage: error instanceof Error ? error.message : String(error),
      event: "dynamic_workflow.run.reconcile_failed",
      module: "bootstrap.app",
    });
    return;
  }
  for (const record of orphans) {
    if (TERMINAL_RUN_STATUSES.has(record.status)) continue;
    try {
      journal.updateRunStatus(record.runId, "stopped", { stopReason: "interrupted", failure: interruptedRunFailure(record.runId), });
      logger?.warn?.("Dynamic workflow run reconciled as interrupted", {
        event: "dynamic_workflow.run.reconciled_interrupted",
        module: "bootstrap.app",
        previousStatus: record.status,
        runId: record.runId,
      });
    } catch (error) {
      logger?.warn?.("Dynamic workflow orphan run reconciliation failed", {
        errorMessage: error instanceof Error ? error.message : String(error),
        event: "dynamic_workflow.run.reconcile_failed",
        module: "bootstrap.app",
        runId: record.runId,
      });
    }
  }
}
