import { createMemoryDiagnosticsRegistry, createMemorySampleWriteGate, formatMemorySampleLine, MEMORY_SAMPLE_INTERVAL_MS, type MemoryDiagnosticsRegistry, type MemorySample, type RendererHeapSample } from "@lcode/shared";
import { logMemoryDiagnostics } from "@/logger.js";
export const uiMemoryDiagnosticsRegistry: MemoryDiagnosticsRegistry = createMemoryDiagnosticsRegistry();
interface RendererHeapSnapshot { usedJSHeapSize?: number; totalJSHeapSize?: number; }
function readRendererHeapSnapshot(): RendererHeapSnapshot | undefined {
    if (typeof performance === "undefined") {
        return undefined;
    }
    const memory = (performance as Performance & { memory?: RendererHeapSnapshot; }).memory;
    if (!memory || typeof memory.usedJSHeapSize !== "number") {
        return undefined;
    }
    return memory;
}
interface StartMemoryDiagnosticsLoggerOptions {
    intervalMs?: number;
    now?: () => number;
    readHeap?: () => RendererHeapSnapshot | undefined;
    write?: (line: string) => void;
    registry?: MemoryDiagnosticsRegistry;
    reportHeapSample?: (sample: RendererHeapSample) => void;
}
interface MemoryDiagnosticsLoggerHandle { sampleNow(): boolean; stop(): void; }
export function startMemoryDiagnosticsLogger(options: StartMemoryDiagnosticsLoggerOptions = {}): MemoryDiagnosticsLoggerHandle {
    const now = options.now ?? (() => Date.now());
    const readHeap = options.readHeap ?? readRendererHeapSnapshot;
    const write = options.write ?? logMemoryDiagnostics;
    const registry = options.registry ?? uiMemoryDiagnosticsRegistry;
    const reportHeapSample = options.reportHeapSample;
    const gate = createMemorySampleWriteGate();
    const sampleNow = (): boolean => {
        try {
            const heap = readHeap();
            const heapUsedKb = heap ? Math.round(heap.usedJSHeapSize! / 1024) : undefined;
            if (heapUsedKb !== undefined) {
                try {
                    reportHeapSample?.({ heapUsedKb });
                }
                catch {
                }
            }
            const sample: MemorySample = { role: "renderer", counters: registry.collect(), };
            if (heap) {
                sample.heapUsedKb = heapUsedKb;
                if (typeof heap.totalJSHeapSize === "number") {
                    sample.heapTotalKb = Math.round(heap.totalJSHeapSize / 1024);
                }
            }
            const reason = gate.evaluate(sample, now());
            if (!reason) {
                return false;
            }
            write(formatMemorySampleLine(sample, reason));
            return true;
        }
        catch {
            return false;
        }
    };
    let handle: ReturnType<typeof setInterval> | undefined = setInterval(sampleNow, options.intervalMs ?? MEMORY_SAMPLE_INTERVAL_MS);
    return {
        sampleNow,
        stop() {
            if (handle === undefined) {
                return;
            }
            clearInterval(handle);
            handle = undefined;
        },
    };
}
