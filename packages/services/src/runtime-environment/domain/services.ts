import type { ManagedServiceReceipt } from "@lcode/shared";
export interface ServiceDefinition {
  serviceId: string;
  purpose: string;
  argv: string[];
  cwd: string;
  env?: Record<string, string>;
  ports?: number[];
  dependsOn?: string[];
  writesSource?: boolean;
}
export function nextGenerationAfter(previous: ManagedServiceReceipt | null): number {
  return (previous?.generation ?? 0) + 1;
}
export function hasServiceExitProof(receipt: ManagedServiceReceipt): boolean {
  return (receipt.state === "stopped" || receipt.state === "failed") && Boolean(receipt.stoppedAt);
}
export function reconcileStartIntent(params: { existing: ManagedServiceReceipt | null; requestedRevision: number; expectedGeneration?: number; }): { action: "reuse" | "start" | "needsRestart" | "blocked"; receipt?: ManagedServiceReceipt } {
  const { existing, requestedRevision, expectedGeneration } = params;
  if (expectedGeneration !== undefined && expectedGeneration !== existing?.generation)
    return { action: "needsRestart", receipt: existing ?? undefined };
  if (!existing || hasServiceExitProof(existing)) return { action: "start" };
  if (existing.revision !== requestedRevision) return { action: "needsRestart", receipt: existing };
  if (existing.state === "starting" || existing.state === "running")
    return { action: "reuse", receipt: existing };
  return { action: "blocked", receipt: existing };
}
export function serviceUrlOrigin(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return undefined;
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}
