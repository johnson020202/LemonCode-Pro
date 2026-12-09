import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { sanitizeModelIODebugRecord } from "./runner-debug-redaction.js";
import { stringMetadata } from "./runner-record.js";
import { buildModelIOCompactionState, compactModelIORecord, prepareModelIORecordForWrite, type ModelIOCompactionState } from "./runner-debug-compaction.js";
const MAX_ROLLOUT_FILES = 3;
const MAX_ROLLOUT_SESSION_BYTES = 64 * 1024 * 1024;
const MAX_DEBUG_SESSION_BYTES = 256 * 1024 * 1024;
const MAX_ROLLOUT_BASELINE_MESSAGES = 64;
const MAX_DEBUG_BASELINE_MESSAGES = 256;
const modelIOCompactionStates = new Map<string, ModelIOCompactionState>();
export function writeModelIODebugRecord(record: Record<string, unknown>, debugDir?: string, isDev?: boolean, modelIoFullRetentionEnabled = false): void {
    try {
        const sanitizedRecord = sanitizeModelIODebugRecord(record);
        const development = isDev ?? false;
        const dir = debugDir ?? getModelIOBaseDir(isDev ?? false);
        mkdirSync(dir, { recursive: true });
        const sessionSegment = sanitizeFileSegment(stringMetadata(sanitizedRecord.sessionId)) || "no-session";
        const fileName = `model-io-${sessionSegment}.jsonl`;
        const filePath = join(dir, fileName);
        const fileExists = existsSync(filePath);
        if (modelIoFullRetentionEnabled) {
            appendFileSync(filePath, `${stringifyDebugRecord(sanitizedRecord)}\n`, "utf8");
            modelIOCompactionStates.set(filePath, buildModelIOCompactionState(sanitizedRecord));
            return;
        }
        if (!development && !fileExists) {
            rotateModelIOFiles(dir, MAX_ROLLOUT_FILES - 1);
        }
        const existingBytes = fileExists ? readFileSize(filePath) : 0;
        const maxSessionBytes = development ? MAX_DEBUG_SESSION_BYTES : MAX_ROLLOUT_SESSION_BYTES;
        const resetForSizeLimit = existingBytes >= maxSessionBytes;
        const preparedRecord = prepareModelIORecordForWrite(sanitizedRecord, development);
        const previousState = fileExists && !resetForSizeLimit ? modelIOCompactionStates.get(filePath) : undefined;
        const compacted = compactModelIORecord(preparedRecord, previousState, {
            maxBaselineMessages: development
                ? MAX_DEBUG_BASELINE_MESSAGES
                : MAX_ROLLOUT_BASELINE_MESSAGES,
            preserveFullBodyMessages: Boolean(preparedRecord.error),
        });
        const recordToWrite = resetForSizeLimit
            ? {
                ...compacted,
                modelIOReset: {
                    maxFileBytes: maxSessionBytes,
                    previousFileBytes: existingBytes,
                    reason: "session_file_size_limit",
                },
            }
            : compacted;
        const line = `${stringifyDebugRecord(recordToWrite)}\n`;
        if (resetForSizeLimit) {
            writeFileSync(filePath, line, "utf8");
        }
        else {
            appendFileSync(filePath, line, "utf8");
        }
        modelIOCompactionStates.set(filePath, buildModelIOCompactionState(preparedRecord));
    }
    catch {
    }
}
function rotateModelIOFiles(dir: string, maxFiles: number): void {
    let files: string[];
    try {
        files = readdirSync(dir).filter((name) => name.startsWith("model-io-") && name.endsWith(".jsonl"));
    }
    catch {
        return;
    }
    let removeCount = files.length - maxFiles;
    if (removeCount <= 0) {
        return;
    }
    const oldestFirst = files
        .map((name) => {
        try {
            return { name, mtimeMs: statSync(join(dir, name)).mtimeMs };
        }
        catch {
            return { name, mtimeMs: 0 };
        }
    })
        .sort((left, right) => left.mtimeMs - right.mtimeMs)
        .map((entry) => entry.name);
    for (const name of oldestFirst) {
        if (removeCount <= 0)
            break;
        const filePath = join(dir, name);
        try {
            rmSync(filePath, { force: true });
            modelIOCompactionStates.delete(filePath);
            removeCount -= 1;
        }
        catch {
        }
    }
}
function sanitizeFileSegment(value?: string): string {
    if (!value) {
        return "";
    }
    return value
        .replace(/[^a-zA-Z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
}
function getModelIOBaseDir(isDev: boolean): string {
    return join(homedir(), ".lcode", "cli", isDev ? "debug" : "rollout");
}
function stringifyDebugRecord(record: Record<string, unknown>): string {
    return JSON.stringify(record);
}
function readFileSize(filePath: string): number {
    try {
        return statSync(filePath).size;
    }
    catch {
        return 0;
    }
}
