import type { JournalStorePort, RunEvent, StoredEvent } from "@lcode/dynamic-workflow";
export function createJournalSequenceCapture(journal: JournalStorePort): { journal: JournalStorePort; sequenceOf: (event: RunEvent) => number; timeOf: (event: RunEvent) => number | undefined; } {
    let lastStored: StoredEvent | undefined;
    let appendedEvent: RunEvent | undefined;
    const wrapped: JournalStorePort = {
        createRun: (record) => journal.createRun(record),
        getRun: (runId) => journal.getRun(runId),
        updateRunStatus: (runId, status, settlement) => journal.updateRunStatus(runId, status, settlement),
        updateRunUsage: (runId, spentTokens) => journal.updateRunUsage(runId, spentTokens),
        putActor: (record) => journal.putActor(record),
        getActor: (runId, siteId, ordinal) => journal.getActor(runId, siteId, ordinal),
        listActors: (runId) => journal.listActors(runId),
        putNode: (record) => journal.putNode(record),
        getNode: (runId, siteId, ordinal) => journal.getNode(runId, siteId, ordinal),
        listNodes: (runId) => journal.listNodes(runId),
        appendEvent: (runId, event) => {
            const stored = journal.appendEvent(runId, event);
            lastStored = stored;
            appendedEvent = event;
            return stored;
        },
        listEvents: (runId, opts) => journal.listEvents(runId, opts),
    };
    return {
        journal: wrapped,
        sequenceOf: (event) => lastStored?.event === event ? lastStored.sequence : (lastStored?.sequence ?? 0),
        timeOf: (event) => appendedEvent === event ? lastStored?.timeCreated : undefined,
    };
}
