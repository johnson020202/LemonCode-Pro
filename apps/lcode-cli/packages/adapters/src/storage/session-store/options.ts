export type ForkCommitFaultStage = "afterChild" | "afterMessages" | "afterGoal" | "afterEntries" | "afterInput" | "afterCommandFact" | "beforeCommit";
export interface SqliteSessionStoreOptions { dbPath?: string; forkCommitFaultAt?: ForkCommitFaultStage; startupLockTimeoutMs?: number; }
export interface SessionStoreDebugCounts {
    sessions: number;
    messages: number;
    parts: number;
    todos: number;
    targets: number;
    sessionEntries: number;
    permissions: number;
    localSettings: number;
    schemaMigrations: number;
    inputHistory: number;
    modelUsage: number;
    toolUsage: number;
    turnUsage: number;
}
