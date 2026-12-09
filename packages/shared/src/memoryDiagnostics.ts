export type MemorySampleRole = "main" | "renderer" | "utility_host" | "agent_node";
export type MemorySampleWriteReason = "first" | "changed" | "heartbeat";
export interface MemorySampleFields {
    rssKb?: number;
    heapUsedKb?: number;
    heapTotalKb?: number;
    externalKb?: number;
    arrayBuffersKb?: number;
}
export interface MemorySample extends MemorySampleFields { role: MemorySampleRole; counters: Record<string, number>; }
export interface MemorySampleWriteGateOptions { heapDeltaRatio?: number; nativeDeltaRatio?: number; heartbeatMs?: number; }
export interface MemorySampleWriteGate { evaluate(sample: MemorySample, nowMs: number): MemorySampleWriteReason | null; }
export const MEMORY_SAMPLE_INTERVAL_MS = 60000;
export const MEMORY_SAMPLE_HEAP_DELTA_RATIO = 0.05;
export const MEMORY_SAMPLE_NATIVE_DELTA_RATIO = 0.1;
export const MEMORY_SAMPLE_HEARTBEAT_MS = 300000;
const MEMORY_FIELD_ORDER: readonly (keyof MemorySampleFields)[] = [ "rssKb", "heapUsedKb", "heapTotalKb", "externalKb", "arrayBuffersKb", ];
function countersDiffer(a: Record<string, number>, b: Record<string, number>): boolean {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
        if (a[key] !== b[key]) {
            return true;
        }
    }
    return false;
}
function exceedsRatio(current: number | undefined, previous: number | undefined, ratio: number): boolean {
    return (current !== undefined &&
        previous !== undefined &&
        Math.abs(current - previous) > Math.max(previous, 1) * ratio);
}
export function createMemorySampleWriteGate(options: MemorySampleWriteGateOptions = {}): MemorySampleWriteGate {
    const heapDeltaRatio = options.heapDeltaRatio ?? MEMORY_SAMPLE_HEAP_DELTA_RATIO;
    const nativeDeltaRatio = options.nativeDeltaRatio ?? MEMORY_SAMPLE_NATIVE_DELTA_RATIO;
    const heartbeatMs = options.heartbeatMs ?? MEMORY_SAMPLE_HEARTBEAT_MS;
    let lastWritten: MemorySample | undefined;
    let lastWrittenAt = 0;
    return {
        evaluate(sample, nowMs) {
            let reason: MemorySampleWriteReason | null = null;
            if (!lastWritten) {
                reason = "first";
            }
            else if (exceedsRatio(sample.heapUsedKb, lastWritten.heapUsedKb, heapDeltaRatio) ||
                exceedsRatio(sample.rssKb, lastWritten.rssKb, nativeDeltaRatio) ||
                exceedsRatio(sample.externalKb, lastWritten.externalKb, nativeDeltaRatio)) {
                reason = "changed";
            }
            else if (countersDiffer(sample.counters, lastWritten.counters)) {
                reason = "changed";
            }
            else if (nowMs - lastWrittenAt >= heartbeatMs) {
                reason = "heartbeat";
            }
            if (reason) {
                lastWritten = { ...sample, counters: { ...sample.counters } };
                lastWrittenAt = nowMs;
            }
            return reason;
        },
    };
}
export function bytesToKb(bytes: number): number {
    return Math.round(bytes / 1024);
}
export function memoryUsageToSampleFields(usage: { rss?: number; heapUsed?: number; heapTotal?: number; external?: number; arrayBuffers?: number; }): MemorySampleFields {
    const fields: MemorySampleFields = {};
    if (typeof usage.rss === "number")
        fields.rssKb = bytesToKb(usage.rss);
    if (typeof usage.heapUsed === "number")
        fields.heapUsedKb = bytesToKb(usage.heapUsed);
    if (typeof usage.heapTotal === "number")
        fields.heapTotalKb = bytesToKb(usage.heapTotal);
    if (typeof usage.external === "number")
        fields.externalKb = bytesToKb(usage.external);
    if (typeof usage.arrayBuffers === "number") {
        fields.arrayBuffersKb = bytesToKb(usage.arrayBuffers);
    }
    return fields;
}
export function formatMemorySampleLine(sample: MemorySample, reason: MemorySampleWriteReason): string {
    const parts = [`[memory]`, `role=${sample.role}`, `reason=${reason}`];
    for (const field of MEMORY_FIELD_ORDER) {
        const value = sample[field];
        if (typeof value === "number" && Number.isFinite(value)) {
            parts.push(`${field}=${Math.round(value)}`);
        }
    }
    for (const key of Object.keys(sample.counters).sort()) {
        const value = sample.counters[key];
        if (typeof value === "number" && Number.isFinite(value)) {
            parts.push(`${key}=${Math.round(value)}`);
        }
    }
    return parts.join(" ");
}
export type MemoryDiagnosticsProvider = () => Record<string, number>;
export interface MemoryDiagnosticsRegistry {
    register(name: string, provider: MemoryDiagnosticsProvider): { dispose(): void; };
    collect(): Record<string, number>;
}
export function createMemoryDiagnosticsRegistry(): MemoryDiagnosticsRegistry {
    const providers = new Map<string, MemoryDiagnosticsProvider>();
    return {
        register(name, provider) {
            providers.set(name, provider);
            return {
                dispose() {
                    if (providers.get(name) === provider) {
                        providers.delete(name);
                    }
                },
            };
        },
        collect() {
            const result: Record<string, number> = {};
            for (const [name, provider] of providers) {
                try {
                    for (const [key, value] of Object.entries(provider())) {
                        if (typeof value === "number" && Number.isFinite(value)) {
                            result[`${name}.${key}`] = value;
                        }
                    }
                }
                catch {
                }
            }
            return result;
        },
    };
}
