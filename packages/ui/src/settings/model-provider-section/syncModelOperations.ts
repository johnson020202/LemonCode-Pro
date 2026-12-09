import type { ModelConnectivityResult } from "@lcode/shared";
export const MODEL_PROBE_CONCURRENCY = 4;
export interface SyncModelProbeResult {
    readonly id: string;
    readonly success: boolean;
    readonly stage?: "probe" | "save";
    readonly message?: string;
    readonly inconclusive?: boolean;
}
const INCONCLUSIVE_MESSAGE = /cancelled|aborted|timed? ?out|timeout/i;
export function isInconclusiveProbeMessage(message: string | undefined): boolean {
    return message !== undefined && INCONCLUSIVE_MESSAGE.test(message);
}
export function isInconclusiveProbeError(error: { readonly message: string; readonly code?: string; }): boolean {
    if (error.code === "inconclusive")
        return true;
    if (error.code !== undefined)
        return false;
    return isInconclusiveProbeMessage(error.message);
}
export function normalizeModelIds(ids: readonly string[]): string[] {
    return [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
}
export function filterModelIds(ids: readonly string[], query: string): string[] {
    const normalized = query.trim().toLowerCase();
    return ids.filter((id) => id.toLowerCase().includes(normalized));
}
export function selectedModelIds(rows: readonly string[], selected: ReadonlySet<string>): string[] {
    return normalizeModelIds(rows).filter((id) => selected.has(id));
}
export function probeTargetIds(rows: readonly string[], visibleRows: readonly string[], selected: ReadonlySet<string>, searching: boolean): string[] {
    return normalizeModelIds(searching ? visibleRows : rows).filter((id) => selected.has(id));
}
export async function probeAndSyncModel({ id, signal, isConfigured, probe, add, setEnabled, }: {
    id: string;
    signal: AbortSignal;
    isConfigured: () => boolean;
    probe: () => Promise<ModelConnectivityResult>;
    add: () => Promise<void>;
    setEnabled: (enabled: boolean) => Promise<void>;
}): Promise<SyncModelProbeResult> {
    if (signal.aborted)
        return { id, success: false };
    const wasConfigured = isConfigured();
    let result: ModelConnectivityResult;
    try {
        result = await probe();
    }
    catch (error) {
        result = { success: false, error: { message: errorMessage(error) } };
    }
    if (signal.aborted || (wasConfigured && !isConfigured()))
        return { id, success: false };
    if (result.success) {
        try {
            if (isConfigured())
                await setEnabled(true);
            else
                await add();
        }
        catch (error) {
            return { id, success: false, stage: "save", message: errorMessage(error) };
        }
        return { id, success: true };
    }
    const inconclusive = isInconclusiveProbeError(result.error);
    if (!inconclusive) {
        try {
            if (isConfigured())
                await setEnabled(false);
        }
        catch (error) {
            return { id, success: false, stage: "save", message: errorMessage(error) };
        }
    }
    return {
        id,
        success: false,
        stage: "probe",
        message: result.error.message,
        ...(inconclusive ? { inconclusive: true } : {}),
    };
}
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
export async function runCancelablePool<TInput, TResult>({ items, concurrency, shouldContinue, run, onResult, }: {
    items: readonly TInput[];
    concurrency: number;
    shouldContinue: () => boolean;
    run: (item: TInput) => Promise<TResult>;
    onResult: (result: TResult) => void;
}): Promise<void> {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
        throw new Error("concurrency must be a positive integer");
    }
    let cursor = 0;
    let failed = false;
    const worker = async () => {
        while (!failed && shouldContinue()) {
            const index = cursor;
            cursor += 1;
            const item = items[index];
            if (item === undefined)
                return;
            try {
                const result = await run(item);
                if (!shouldContinue())
                    return;
                onResult(result);
            }
            catch (error) {
                failed = true;
                throw error;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
}
