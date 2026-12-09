import type { TraceContext } from "../tracing/tracer.js";
import type { BrowserCommand } from "./browser-control/commands.js";
import type { BrowserBackendDescriptor } from "./browser-control/context.js";
import type { BrowserCommandResult } from "./browser-control/results.js";
export interface BrowserControlExecuteInput {
  browserId: string;
  browserGeneration: number;
  sessionId: string;
  turnId?: string;
  command: BrowserCommand;
  traceContext?: TraceContext;
  signal?: AbortSignal;
}
export interface BrowserControlListInput { sessionId: string; turnId?: string; traceContext?: TraceContext; signal?: AbortSignal; }
export interface BrowserControlPort {
  createChildScope?(input: { parentSessionId: string; sessionId: string }): BrowserControlPort;
  list(input: BrowserControlListInput): Promise<BrowserBackendDescriptor[]>;
  execute(input: BrowserControlExecuteInput): Promise<BrowserCommandResult>;
  turnEnded?(input: BrowserControlListInput): Promise<void>;
  closeSession?(input: BrowserControlListInput): Promise<void>;
}
export { BROWSER_VIEWPORT_LIMITS } from "./browser-control/context.js";
export type { BrowserBackendType, BrowserCapabilityDescriptor, BrowserBackendDescriptor, BrowserBackendListResult, BrowserClientMode, BrowserSessionContextKind, BrowserViewportSize, BrowserDiscoveryContext, BrowserSessionContext, BrowserMouseButton, BrowserKeyModifier, BrowserPoint } from "./browser-control/context.js";
export type { BrowserPlaywrightModifier, BrowserPlaywrightLocatorOperation, BrowserPlaywrightAction, BrowserRecordingAction, BrowserRecordingOptions, BrowserRecordingArtifact, BrowserRecordingJob } from "./browser-control/actions.js";
export type { BrowserCommandMethod, BrowserCommand } from "./browser-control/commands.js";
export type { BrowserErrorCode, BrowserPageState, BrowserSnapshotElement, BrowserSnapshotDomNode, BrowserSnapshot, BrowserTabSummary, BrowserUserTabInfo, BrowserResponseMeta, BrowserDialog, BrowserCommandResult } from "./browser-control/results.js";
