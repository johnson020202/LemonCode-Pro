import { createHash, randomUUID } from "node:crypto";
import { SqliteSessionStore, type SqliteMigrationProgress } from "@lcode/adapters/storage";
import { classifyDatabaseStartupError, databaseStartupErrorDetails, lcodeProtocolNotifications, lcodeStorageStartupStateSchema, type LCodeStorageStartupState } from "@lcode/shared";
export async function openProtocolStartupStorage(options: { dbPath: string; output: NodeJS.WritableStream; onProgress?: (progress: LCodeStorageStartupState) => void; }): Promise<SqliteSessionStore> {
    const attemptId = randomUUID();
    const databaseId = createHash("sha256").update(options.dbPath).digest("hex");
    let sequence = 0;
    let failedReported = false;
    const report = async (progress: SqliteMigrationProgress) => {
        const params = lcodeStorageStartupStateSchema.parse({
            schemaVersion: 1,
            attemptId,
            databaseId,
            databaseKind: "session",
            sequence: ++sequence,
            ...progress,
        });
        failedReported ||= params.phase === "failed";
        options.onProgress?.(params);
        await new Promise<void>((resolve, reject) => {
            options.output.write(`${JSON.stringify({ method: lcodeProtocolNotifications.storageStartup, params })}\n`, (error?: Error | null) => (error ? reject(error) : resolve()));
        });
    };
    try {
        await report({ phase: "checking", elapsedMs: 0 });
        return await SqliteSessionStore.openStartup({ dbPath: options.dbPath }, { onProgress: report });
    }
    catch (error) {
        if (!failedReported) {
            try {
                await report({
                    phase: "failed",
                    elapsedMs: 0,
                    errorCode: classifyDatabaseStartupError(error),
                    ...databaseStartupErrorDetails(error),
                });
            }
            catch {
            }
        }
        throw error;
    }
}
export async function prepareProtocolStartupStorage(options: { dbPath: string; input: NodeJS.ReadableStream; output: NodeJS.WritableStream; }): Promise<void> {
    const { createInterface } = await import("node:readline");
    const { lcodeStoragePathReadySchema, classifyDatabaseStartupError } = await import("@lcode/shared");
    const lines = createInterface({ input: options.input });
    let timer: ReturnType<typeof setTimeout>;
    const acknowledgement = new Promise<boolean>((resolve, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error("Storage observation handshake timed out"), { kind: "startup_status_timeout", })), 30000);
        lines.once("line", (line) => {
            try {
                if (line.length > 1024)
                    throw new Error("Invalid storage acknowledgement");
                const ack = lcodeStoragePathReadySchema.parse(JSON.parse(line));
                resolve(ack.reuse ?? false);
            }
            catch (error) {
                reject(error);
            }
        });
        lines.once("close", () => reject(Object.assign(new Error("Storage preparation input closed"), { kind: "transport_closed" })));
    });
    void acknowledgement.catch(() => { });
    let store: SqliteSessionStore | undefined;
    let failed = false;
    let failure: unknown;
    const write = (frame: unknown) => new Promise<void>((resolve, reject) => {
        options.output.write(`${JSON.stringify(frame)}\n`, (error?: Error | null) => error ? reject(error) : resolve());
    });
    try {
        await write({ method: "startup/storagePath", params: { path: options.dbPath } });
        const reuse = await acknowledgement;
        clearTimeout(timer!);
        lines.close();
        if (!reuse) {
            store = await openProtocolStartupStorage(options);
            store.close();
            store = undefined;
        }
        await write({ method: "startup/storagePrepared", params: {} });
    }
    catch (error) {
        failed = true;
        failure = error;
        try {
            await write({
                method: "startup/storageState",
                params: {
                    schemaVersion: 1,
                    attemptId: randomUUID(),
                    databaseId: createHash("sha256").update(options.dbPath).digest("hex"),
                    databaseKind: "session",
                    sequence: 1,
                    phase: "failed",
                    elapsedMs: 0,
                    errorCode: classifyDatabaseStartupError(error),
                    ...databaseStartupErrorDetails(error),
                },
            });
        }
        catch {
        }
    }
    for (const cleanup of [() => clearTimeout(timer!), () => lines.close(), () => store?.close()]) {
        try {
            cleanup();
        }
        catch (error) {
            if (!failed) {
                failed = true;
                failure = error;
            }
        }
    }
    if (failed)
        throw failure;
}
