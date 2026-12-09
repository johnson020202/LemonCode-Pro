import type { DwfRunIntrospectionQueries, DwfRunSessionListItem } from "@lcode/adapters/storage";
import type { CreateSessionTaskLinkInput, Logger, SessionStorePort } from "@lcode/contracts";
import type { JournalStorePort, RunRecord } from "@lcode/dynamic-workflow";
export interface DynamicWorkflowTaskLinkStore { createSessionTaskLink(input: CreateSessionTaskLinkInput): Promise<unknown>; }
export function isDynamicWorkflowTaskLinkStore(store: SessionStorePort | undefined): store is SessionStorePort & DynamicWorkflowTaskLinkStore {
    return (typeof (store as { createSessionTaskLink?: unknown; } | undefined)?.createSessionTaskLink ===
        "function");
}
export function resolveDynamicWorkflowJournalStore(sessionStore: SessionStorePort | undefined, logger?: Logger): JournalStorePort | undefined {
    const candidate = sessionStore as (SessionStorePort & { workflowJournalStore?: () => JournalStorePort; }) | undefined;
    if (typeof candidate?.workflowJournalStore !== "function") {
        logger?.info?.("Dynamic workflow run service disabled: session store has no dwf journal", {
            event: "dynamic_workflow.run_service.unavailable",
            module: "bootstrap.app",
            reason: "session_store_missing_workflow_journal_store",
        });
        return undefined;
    }
    return candidate.workflowJournalStore();
}
interface DynamicWorkflowJournalStore extends JournalStorePort {
    listNonTerminalRuns(parentSessionId: string): RunRecord[];
    listRunsByParentSession(parentSessionId: string, limit: number): DwfRunSessionListItem[];
}
export function supportsNonTerminalRunQuery(journal: JournalStorePort): journal is JournalStorePort & Pick<DynamicWorkflowJournalStore, "listNonTerminalRuns"> {
    return (typeof (journal as Partial<DynamicWorkflowJournalStore>).listNonTerminalRuns === "function");
}
export function supportsRunEnumeration(journal: JournalStorePort): journal is JournalStorePort & Pick<DynamicWorkflowJournalStore, "listRunsByParentSession"> {
    return (typeof (journal as Partial<DynamicWorkflowJournalStore>).listRunsByParentSession === "function");
}
export interface DynamicWorkflowIntrospectableJournal extends JournalStorePort, DwfRunIntrospectionQueries { }
export function supportsRunIntrospection(journal: JournalStorePort): journal is DynamicWorkflowIntrospectableJournal {
    const candidate = journal as Partial<DwfRunIntrospectionQueries>;
    return (typeof candidate.countNodesByStatus === "function" &&
        typeof candidate.getRunRow === "function" &&
        typeof candidate.listRecentLogEvents === "function" &&
        typeof candidate.listRuns === "function");
}
