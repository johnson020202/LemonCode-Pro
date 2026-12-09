import type { IDisposable, Event } from "@lcode/rpc";
export interface RemoteEnvironment { platform: string; arch: string; }
export interface StdioStream {
  stdin: NodeJS.WritableStream;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  onClose: Event<number>;
}
export type RemoteDisconnectReason = "error" | "close" | "end";
export interface RemoteDisconnectEvent { reason: RemoteDisconnectReason; error?: Error; }
export interface RemoteUploadProgress { uploadedBytes: number; totalBytes: number; }
export interface RemoteUploadOptions { onProgress?: (progress: RemoteUploadProgress) => void; signal?: AbortSignal; }
export interface IRemoteBackend extends IDisposable {
  resolveRuntimeProxy?(proxyUrl: string): Promise<string>;
  disposeAndWait?(options?: { graceTimeoutMs?: number; killWaitTimeoutMs?: number }): Promise<void>;
  onDidDisconnect?: Event<RemoteDisconnectEvent>;
  detect(): Promise<RemoteEnvironment>;
  upload(localPath: string, remotePath: string, options?: RemoteUploadOptions): Promise<void>;
  exec(command: string): Promise<StdioStream>;
  exists(remotePath: string): Promise<boolean>;
  readFile(remotePath: string): Promise<string>;
}
