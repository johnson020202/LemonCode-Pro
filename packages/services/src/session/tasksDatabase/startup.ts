import type { DatabaseMigrationFacts } from "@lcode/shared";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { createRequire } from "node:module";
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
import { TaskIndexRepo } from "#src/session/taskIndexRepo.js";
import { AutomationRepo } from "#src/session/automationRepo.js";
import { OffPeakTaskRepo } from "#src/session/offPeakTaskRepo.js";
import { runTasksDatabaseMigrations, inspectTasksMigrationKind } from "#src/session/tasksDatabase/migrations.js";
import { markTasksStorageMigrated, markTasksStoragePrepared } from "#src/session/tasksDatabase/prepared.js";
import { NO_TASKS_STORAGE_STARTUP_FAILURE, closeTasksStorageStartupResources, type TasksStorageStartupFailure } from "#src/session/tasksDatabase/startupResourceCleanup.js";
type TasksStoragePhase = "checking" | "waiting_for_lock" | "migrating" | "maintaining" | "committing" | "ready";
const LOCK_WAIT_MS = 60 * 60000;
export async function prepareTasksIndexStorage(path: string, onProgress: (phase: TasksStoragePhase, migration?: DatabaseMigrationFacts) => void): Promise<void> {
    const report = (phase: TasksStoragePhase, migration?: DatabaseMigrationFacts) => onProgress(phase, migration ? { ...migration } : undefined);
    report("checking");
    await mkdir(dirname(path), { recursive: true });
    const db = new DatabaseSync(path);
    let failure: TasksStorageStartupFailure = NO_TASKS_STORAGE_STARTUP_FAILURE;
    let migration: DatabaseMigrationFacts | undefined;
    try {
        db.exec("PRAGMA busy_timeout = 25");
        db.exec("PRAGMA foreign_keys = ON");
        const deadline = Date.now() + LOCK_WAIT_MS;
        const acquire = async (operation: string | (() => void)) => {
            let waiting = false;
            for (;;) {
                try {
                    if (typeof operation === "string")
                        db.exec(operation);
                    else
                        operation();
                    return;
                }
                catch (error) {
                    const code = (error as { errcode?: number; }).errcode;
                    if (typeof code !== "number" || (code & 255) !== 5)
                        throw error;
                    if (Date.now() >= deadline)
                        throw Object.assign(new Error("Task storage lock wait expired", { cause: error }), { kind: "lock_timeout", });
                    if (!waiting) {
                        waiting = true;
                        report("waiting_for_lock", migration);
                    }
                    await new Promise<void>((resolve) => setTimeout(resolve, 100));
                }
            }
        };
        await acquire("PRAGMA journal_mode = WAL");
        db.exec("PRAGMA synchronous = NORMAL");
        await acquire(() => {
            migration = { kind: inspectTasksMigrationKind(db), executedCount: 0, committedCount: 0 };
        });
        report("checking", migration);
        await acquire("BEGIN IMMEDIATE");
        runTasksDatabaseMigrations(db, { transactionOpen: true, migration, onProgress: report });
        report("maintaining", migration);
    }
    catch (error) {
        failure = { failed: true, error };
        if (migration && error && typeof error === "object") {
            try {
                Object.assign(error, { startupMigration: { ...migration } });
            }
            catch {
            }
        }
    }
    closeTasksStorageStartupResources(failure, [() => db.close()]);
    markTasksStorageMigrated(path);
    const repos = [ new TaskIndexRepo(path, LOCK_WAIT_MS), new AutomationRepo(path, LOCK_WAIT_MS), new OffPeakTaskRepo(path, LOCK_WAIT_MS), ];
    let preparationFailure: TasksStorageStartupFailure = NO_TASKS_STORAGE_STARTUP_FAILURE;
    try {
        for (const repo of repos)
            await repo.ensureReady();
    }
    catch (error) {
        preparationFailure = { failed: true, error };
    }
    closeTasksStorageStartupResources(preparationFailure, repos.map((repo) => () => repo.close({ throwOnError: true })));
    markTasksStoragePrepared(path);
    report("ready", migration);
}
