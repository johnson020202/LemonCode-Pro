import { StdioClientTransport, type StdioServerParameters } from "@modelcontextprotocol/client/stdio";
import type { JSONRPCMessage } from "@modelcontextprotocol/client";
import type { ChildProcess } from "node:child_process";
import type { McpProjectEnvironment } from "@lcode/contracts";
import { terminateMcpStdioProcessTree } from "./process-tree.js";
import { attachProcessToWindowsJobObject, type WindowsJobObjectController } from "./windows-job-object.js";
type SdkStdioDispose = (this: StdioClientTransport) => Promise<void>;
const sdkDispose = Object.getOwnPropertyDescriptor(StdioClientTransport.prototype, "_dispose")
  ?.value as SdkStdioDispose | undefined;
type StdioRequestMetaProvider = () => Promise<Record<string, unknown> | undefined>;
interface StdioProcessExitInfo { exitCode: number | null; exitedAt: number; signal: NodeJS.Signals | null; startedAt: number; }
type ProcessTreeStdioServerParameters = Omit<StdioServerParameters, "env"> & {
  env?: Record<string, string | undefined>;
  projectEnvironment?: McpProjectEnvironment;
  spawnSignal?: AbortSignal;
  requestMetaProvider?: StdioRequestMetaProvider;
};
interface ProcessTreeStdioClientTransportOptions { windowsJobObjectFactory?: (pid: number) => Promise<WindowsJobObjectController | undefined>; }
export class ProcessTreeStdioClientTransport extends StdioClientTransport {
  private childProcess?: ChildProcess;
  private lastProcessExit?: StdioProcessExitInfo;
  private readonly requestMetaProvider?: StdioRequestMetaProvider;
  private readonly windowsJobObjectFactory: (
    pid: number,
  ) => Promise<WindowsJobObjectController | undefined>;
  private windowsJobObject?: WindowsJobObjectController;
  private readonly projectEnvironment?: McpProjectEnvironment;
  private readonly spawnSignal?: AbortSignal;
  private closing = false;
  private starting?: Promise<void>;
  private childClosed?: Promise<void>;
  private stopping?: Promise<void>;
  constructor(
    server: ProcessTreeStdioServerParameters,
    options: ProcessTreeStdioClientTransportOptions = {},
  ) {
    super(server as StdioServerParameters);
    this.projectEnvironment = server.projectEnvironment;
    this.spawnSignal = server.spawnSignal;
    this.requestMetaProvider = server.requestMetaProvider;
    this.windowsJobObjectFactory =
      options.windowsJobObjectFactory ?? attachProcessToWindowsJobObject;
  }
  async terminateWindowsJobObject(): Promise<void> {
    const windowsJobObject = this.windowsJobObject;
    this.windowsJobObject = undefined;
    if (!windowsJobObject) return;
    try {
      windowsJobObject.terminate();
    } catch {
    } finally {
      try {
        windowsJobObject.close();
      } catch {
      }
    }
  }
  override async send(message: JSONRPCMessage): Promise<void> {
    const requestMeta = await this.requestMetaProvider?.();
    await super.send(mergeRequestMeta(message, requestMeta));
  }
  override start(): Promise<void> {
    const operation = this.startProcess();
    this.starting = operation;
    return operation;
  }
  private async startProcess(): Promise<void> {
    if (this.closing) throw new Error("MCP transport is closing");
    this.spawnSignal?.throwIfAborted();
    await this.projectEnvironment?.authorizeSpawn();
    this.spawnSignal?.throwIfAborted();
    if (this.closing) throw new Error("MCP transport closed before spawn");
    const startedAt = Date.now();
    await super.start();
    const child = (this as unknown as { _process?: ChildProcess })._process;
    if (!child) return;
    this.childProcess = child;
    this.childClosed = new Promise<void>((resolve) => child.once("close", () => resolve()));
    const recordExit = (exitCode: number | null, signal: NodeJS.Signals | null): void => {
      this.lastProcessExit ??= { exitCode, exitedAt: Date.now(), signal, startedAt, };
    };
    if (child.exitCode !== null || child.signalCode !== null) {
      recordExit(child.exitCode, child.signalCode);
      return;
    }
    child.once("exit", recordExit);
    if (process.platform !== "win32" || this.pid == null) return;
    try {
      this.windowsJobObject = await this.windowsJobObjectFactory(this.pid);
    } catch {
      this.windowsJobObject = undefined;
    }
  }
  get managedEnvironment(): boolean {
    return this.projectEnvironment !== undefined;
  }
  override close(): Promise<void> {
    if (!this.projectEnvironment) return super.close();
    this.stopping ??= this.closeManaged();
    return this.stopping;
  }
  private async closeManaged(): Promise<void> {
    this.closing = true;
    await Promise.allSettled(this.starting ? [this.starting] : []);
    try {
      await this.terminateWindowsJobObject();
      if (this.childProcess?.pid && this.processAlive)
        await terminateMcpStdioProcessTree(this.childProcess.pid);
      await super.close();
      await this.waitForProcessExit();
    } catch (error) {
      this.projectEnvironment!.reportCloseFailure(error);
      throw error;
    }
  }
  async disposeProbe(): Promise<void> {
    this.closing = true;
    await Promise.allSettled(this.starting ? [this.starting] : []);
    try {
      await this.terminateWindowsJobObject();
      if (this.pid != null) await terminateMcpStdioProcessTree(this.pid);
      if (sdkDispose) await sdkDispose.call(this);
      else await this.close();
      if (this.projectEnvironment) await this.waitForProcessExit();
    } catch (error) {
      this.projectEnvironment?.reportCloseFailure(error);
      if (this.projectEnvironment) throw error;
      if (sdkDispose) await sdkDispose.call(this);
      else await this.close();
    }
  }
  private async waitForProcessExit(): Promise<void> {
    const child = this.childProcess;
    if (child && this.processAlive)
      await new Promise<void>((resolve) => child.once("exit", () => resolve()));
    await this.childClosed;
  }
  get processExit(): StdioProcessExitInfo | undefined {
    return this.lastProcessExit;
  }
  get processAlive(): boolean {
    return Boolean(
      this.childProcess &&
      this.childProcess.exitCode === null &&
      this.childProcess.signalCode === null,
    );
  }
}
function mergeRequestMeta(
  message: JSONRPCMessage,
  requestMeta: Record<string, unknown> | undefined,
): JSONRPCMessage {
  if (!("method" in message) || !requestMeta || Object.keys(requestMeta).length === 0) {
    return message;
  }
  const params = isRecord(message.params) ? message.params : {};
  const existingMeta = isRecord(params._meta) ? params._meta : {};
  return { ...message, params: { ...params, _meta: { ...existingMeta, ...requestMeta }, }, } as JSONRPCMessage;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
Object.defineProperty(ProcessTreeStdioClientTransport.prototype, "_dispose", { configurable: true, value(this: ProcessTreeStdioClientTransport): Promise<void> { return this.disposeProbe(); }, });
