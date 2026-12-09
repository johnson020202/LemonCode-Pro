import type { ExecutionContext, TraceContext } from "../tracing/tracer.js";
import type { ProjectMemoryPort } from "./project-memory.port.js";
export type FileSystemErrorCode = "not_found" | "permission_denied" | "is_directory" | "not_file" | "too_large" | "stale_write" | "invalid_path" | "invalid_limit" | "invalid_pattern" | "unsupported" | "cancelled" | "io_error";
export interface FileSystemErrorDetails { code: FileSystemErrorCode; path?: string; message: string; cause?: unknown; }
export class FileSystemPortError extends Error {
    readonly code: FileSystemErrorCode;
    readonly path?: string;
    override readonly cause?: unknown;
    constructor(details: FileSystemErrorDetails) {
        super(details.message);
        this.name = "FileSystemPortError";
        this.code = details.code;
        this.path = details.path;
        this.cause = details.cause;
    }
}
export function createFileSystemError(details: FileSystemErrorDetails): FileSystemPortError {
    return new FileSystemPortError(details);
}
export function isFileSystemPortError(error: unknown): error is FileSystemPortError {
    return error instanceof FileSystemPortError;
}
export type FileSystemNodeKind = "file" | "directory" | "symlink" | "other" | "missing";
export interface FileSystemRevision { id: string; mtimeMs?: number; sizeBytes?: number; hash?: string; }
export type FileSystemLineEndings = "LF" | "CRLF";
export type FileSystemTextEncoding = BufferEncoding | "gb2312" | "gbk" | "gb18030";
export interface FileSystemStatRequest { path: string; trace?: TraceContext; }
export interface FileSystemStatResult {
    path: string;
    kind: FileSystemNodeKind;
    sizeBytes: number;
    mtimeMs?: number;
    revision?: FileSystemRevision;
}
export interface FileSystemCreateDirectoryRequest { path: string; trace?: TraceContext; }
export interface FileSystemCreateDirectoryResult { path: string; }
export interface FileSystemReadTextRequest { path: string; encoding?: FileSystemTextEncoding; maxBytes?: number; trace?: TraceContext; }
export interface FileSystemReadTextResult {
    path: string;
    content: string;
    encoding: FileSystemTextEncoding;
    lineEndings?: FileSystemLineEndings;
    bytesRead: number;
    sizeBytes: number;
    truncated: boolean;
    revision?: FileSystemRevision;
}
export interface FileSystemReadBytesRequest { path: string; maxBytes?: number; trace?: TraceContext; }
export interface FileSystemReadBytesResult {
    path: string;
    content: Uint8Array;
    bytesRead: number;
    sizeBytes: number;
    revision?: FileSystemRevision;
}
export interface FileSystemReadTextRangeRequest {
    path: string;
    encoding?: FileSystemTextEncoding;
    offsetLine?: number;
    limitLines?: number;
    maxBytes?: number;
    trace?: TraceContext;
}
export interface FileSystemReadTextRangeResult {
    path: string;
    content: string;
    encoding: FileSystemTextEncoding;
    lineEndings?: FileSystemLineEndings;
    bytesRead: number;
    sizeBytes: number;
    truncated: boolean;
    startLine: number;
    lineCount: number;
    totalLines: number;
    revision?: FileSystemRevision;
}
export interface FileSystemWriteTextRequest {
    path: string;
    content: string;
    encoding?: FileSystemTextEncoding;
    lineEndings?: FileSystemLineEndings;
    createParents?: boolean;
    atomic?: boolean;
    expectedRevision?: FileSystemRevision;
    expectedMissing?: boolean;
    trace?: TraceContext;
}
export interface FileSystemWriteTextResult { path: string; bytesWritten: number; revision?: FileSystemRevision; }
export interface FileSystemRemoveFileRequest { path: string; missingOk?: boolean; trace?: TraceContext; }
export interface FileSystemRemoveFileResult { path: string; removed: boolean; }
export interface FileSystemListDirectoryRequest { path: string; limit?: number; trace?: TraceContext; }
export interface FileSystemListDirectoryEntry { kind: FileSystemNodeKind; name: string; path: string; }
export interface FileSystemListDirectoryResult {
    durationMs: number;
    entries: FileSystemListDirectoryEntry[];
    numEntries: number;
    path: string;
    truncated: boolean;
}
export interface FileSystemSearchFilesRequest { path: string; pattern: string; maxResults?: number; offset?: number; trace?: TraceContext; }
export interface FileSystemSearchFilesResult {
    path: string;
    pattern: string;
    durationMs: number;
    files: string[];
    numFiles: number;
    truncated: boolean;
}
export type FileSystemTextSearchOutputMode = "content" | "files_with_matches" | "count";
export interface FileSystemSearchTextRequest {
    path: string;
    pattern: string;
    glob?: string;
    outputMode?: FileSystemTextSearchOutputMode;
    beforeContext?: number;
    afterContext?: number;
    context?: number;
    showLineNumbers?: boolean;
    onlyMatching?: boolean;
    ignoreCase?: boolean;
    type?: string;
    headLimit?: number;
    offset?: number;
    multiline?: boolean;
    trace?: TraceContext;
}
export interface FileSystemSearchTextEntry { path: string; lineNumber?: number; text?: string; count?: number; matched?: boolean; }
export interface FileSystemSearchTextResult {
    path: string;
    pattern: string;
    mode: FileSystemTextSearchOutputMode;
    durationMs: number;
    files: string[];
    entries: FileSystemSearchTextEntry[];
    numMatches: number;
    truncated: boolean;
    appliedLimit?: number;
    appliedOffset?: number;
}
export interface FileSystemOperationOptions { signal?: AbortSignal; context?: ExecutionContext; }
export interface FileSystemPort {
    projectMemory?: ProjectMemoryPort;
    createDirectory(request: FileSystemCreateDirectoryRequest, options?: FileSystemOperationOptions): Promise<FileSystemCreateDirectoryResult>;
    stat(request: FileSystemStatRequest, options?: FileSystemOperationOptions): Promise<FileSystemStatResult>;
    readTextFile(request: FileSystemReadTextRequest, options?: FileSystemOperationOptions): Promise<FileSystemReadTextResult>;
    readBinaryFile(request: FileSystemReadBytesRequest, options?: FileSystemOperationOptions): Promise<FileSystemReadBytesResult>;
    readTextFileRange(request: FileSystemReadTextRangeRequest, options?: FileSystemOperationOptions): Promise<FileSystemReadTextRangeResult>;
    writeTextFile(request: FileSystemWriteTextRequest, options?: FileSystemOperationOptions): Promise<FileSystemWriteTextResult>;
    removeFile(request: FileSystemRemoveFileRequest, options?: FileSystemOperationOptions): Promise<FileSystemRemoveFileResult>;
    listDirectory(request: FileSystemListDirectoryRequest, options?: FileSystemOperationOptions): Promise<FileSystemListDirectoryResult>;
    searchFiles(request: FileSystemSearchFilesRequest, options?: FileSystemOperationOptions): Promise<FileSystemSearchFilesResult>;
    searchText(request: FileSystemSearchTextRequest, options?: FileSystemOperationOptions): Promise<FileSystemSearchTextResult>;
}
