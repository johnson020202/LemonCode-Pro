export type BrowserBackendType = "iab" | "extension" | "cdp";
export interface BrowserCapabilityDescriptor { id: string; description: string; }
export interface BrowserBackendDescriptor {
  id: string;
  generation: number;
  type: BrowserBackendType;
  name: string;
  capabilities: { browser?: BrowserCapabilityDescriptor[]; tab?: BrowserCapabilityDescriptor[]; };
  apiSupportOverrides?: Record<string, boolean>;
  metadata?: Record<string, string>;
}
export interface BrowserBackendListResult { browsers: BrowserBackendDescriptor[]; }
export type BrowserClientMode = "desktop-continuous" | "web-remote-replayable";
export type BrowserSessionContextKind = "live" | "cached";
export const BROWSER_VIEWPORT_LIMITS = { minWidth: 320, maxWidth: 3840, minHeight: 320, maxHeight: 2160, } as const;
export interface BrowserViewportSize { width: number; height: number; }
export interface BrowserDiscoveryContext {
  requestId: string;
  workspaceKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  sessionId: string;
  turnId?: string;
  clientMode: BrowserClientMode;
  sessionContext: BrowserSessionContextKind;
}
export interface BrowserSessionContext extends BrowserDiscoveryContext { browserId: string; browserGeneration: number; }
export type BrowserMouseButton = "left" | "right" | "middle";
export type BrowserKeyModifier = "Alt" | "Control" | "ControlOrMeta" | "Meta" | "Shift";
export interface BrowserPoint { x: number; y: number; }
