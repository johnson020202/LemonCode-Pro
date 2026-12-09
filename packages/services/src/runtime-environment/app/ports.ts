import { createHash, randomUUID } from "node:crypto";
import { acquireFileLock } from "@lcode/shared/node";
import type { DependencyReceipt, FrozenManifest, ManagedServiceReceipt, RuntimeEnvironmentRecord, RuntimePreparationOperation } from "@lcode/shared";
import type { ProjectDeclarations } from "../domain/declarations.js";
export interface RuntimeEnvironmentStore {
  lock<T>(key: string, action: () => Promise<T>): Promise<T>;
  claimPreparation(environmentId: string): Promise<(() => Promise<void>) | null>;
  readEnvironment(id: string): Promise<RuntimeEnvironmentRecord | null>;
  saveEnvironment(record: RuntimeEnvironmentRecord): Promise<void>;
  listEnvironments(): Promise<RuntimeEnvironmentRecord[]>;
  readOperation(id: string): Promise<RuntimePreparationOperation | null>;
  saveOperation(operation: RuntimePreparationOperation): Promise<void>;
  readManifest(environmentId: string, revision: number): Promise<FrozenManifest | null>;
  saveManifest(environmentId: string, revision: number, manifest: FrozenManifest): Promise<void>;
  readDependencyReceipt(environmentId: string): Promise<DependencyReceipt | null>;
  saveDependencyReceipt(receipt: DependencyReceipt): Promise<void>;
  readServiceReceipt(
    environmentId: string,
    serviceId: string,
  ): Promise<ManagedServiceReceipt | null>;
  saveServiceReceipt(receipt: ManagedServiceReceipt): Promise<void>;
  listServiceIds(environmentId: string): Promise<string[]>;
  listConsumers(environmentId: string): Promise<import("@lcode/shared").RuntimeConsumerReference[]>;
  saveConsumers(
    environmentId: string,
    references: import("@lcode/shared").RuntimeConsumerReference[],
  ): Promise<void>;
  removeEnvironment(id: string): Promise<void>;
}
export interface ToolBackendPort {
  ensureBackend(): Promise<string>;
  resolveVersion?(params: { key: string; constraint: string; signal?: AbortSignal; }): Promise<string>;
  installTool(params: { key: string; version: string; nodePath?: string; signal?: AbortSignal; }): Promise<{ toolPath: string }>;
  probeBackend(): Promise<{ available: boolean; reason?: string }>;
}
export interface DeclarationReaderPort { read(cwd: string): Promise<ProjectDeclarations>; }
export interface DependencyInstallPort {
  verifyManager?(params: { manager: "npm" | "pnpm"; expectedVersion?: string; toolPaths: Readonly<Record<string, string>>; signal?: AbortSignal; }): Promise<{ version: string; toolPath: string }>;
  install(params: {
    cwd: string;
    command: string;
    env: Record<string, string>;
    manager?: "node" | "pnpm" | "npm";
    managerVersion?: string;
    toolPaths?: Readonly<Record<string, string>>;
    signal?: AbortSignal;
    onOutput?: (output: string) => Promise<void>;
  }): Promise<{ exitCode: number; output: string }>;
}
export interface ServiceProcessPort {
  start(params: {
    environmentId: string;
    serviceId: string;
    generation: number;
    argv: string[];
    cwd: string;
    env?: Record<string, string>;
    signal?: AbortSignal;
    ports?: number[];
  }): Promise<{ pid?: number; urls: string[] }>;
  stop(params: { environmentId: string; serviceId: string; generation: number; pid?: number; }): Promise<{ exitCode?: number } | undefined>;
  onExit?(
    key: { environmentId: string; serviceId: string; generation: number },
    callback: (exitCode: number) => Promise<void>,
  ): void;
}
export function identityKeyOf(scope: { workspacePath: string; workspaceIdentity?: string; }): string {
  return scope.workspaceIdentity?.trim() || scope.workspacePath;
}
export interface ResourceLease { token: string; resourceKey: string; ownerId: string; release: () => Promise<void>; }
export async function acquireResourceLease(params: { locksRoot: string; resourceKey: string; ownerId: string; waitMs?: number; }): Promise<ResourceLease> {
  const key = createHash("sha256")
    .update(process.platform === "win32" ? params.resourceKey.toLowerCase() : params.resourceKey)
    .digest("hex");
  const lockPath = `${params.locksRoot.replace(/\\/g, "/")}/${key}.lock`;
  const release = await acquireFileLock(
    lockPath,
    [50, 100, 200, 500],
    10_000,
    params.waitMs ?? 30_000,
  );
  return { token: randomUUID(), resourceKey: params.resourceKey, ownerId: params.ownerId, release, };
}
export function scopeKeyHash(parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}
export function operationIdFor(
  scope: { workspacePath: string; workspaceIdentity?: string },
  requestId: string,
): string {
  return scopeKeyHash(["operation", identityKeyOf(scope), requestId]);
}
export function environmentIdFor(
  scope: { workspacePath: string; workspaceIdentity?: string },
  bindingId: string | undefined,
  purpose: string,
): string {
  return scopeKeyHash(["environment", identityKeyOf(scope), bindingId ?? null, purpose]);
}
