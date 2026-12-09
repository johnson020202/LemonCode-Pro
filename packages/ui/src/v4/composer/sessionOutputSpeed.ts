import type { ConversationSnapshot } from "@lcode/shared/lcode-protocol-v4";
import { isLiveOutputPhase } from "./sessionTokenStats.js";
export interface SessionOutputSpeed {
    liveRate: number | null;
    average: { rate: number; completedAt: number; } | null;
    pending: boolean;
}
export function readSessionOutputSpeed(snapshot: ConversationSnapshot | null | undefined, observedRate: number | null): SessionOutputSpeed {
    if (!snapshot)
        return { liveRate: null, average: null, pending: false };
    const active = isLiveOutputPhase(snapshot.control.phase);
    const recorded = snapshot.usage.modelOutput;
    const output = recorded?.turnId === snapshot.rows.window.at(-1)?.turnId ? recorded : null;
    const canUseLive = active && (!recorded || Boolean(output?.activeRequestId));
    const liveRate = canUseLive && observedRate !== null && Number.isFinite(observedRate) && observedRate > 0
        ? observedRate
        : null;
    const request = output?.lastRequest;
    const measured = request ? (request.outputTokens * 1000) / request.durationMs : null;
    const validAverage = request &&
        Number.isFinite(request.outputTokens) &&
        request.outputTokens > 0 &&
        Number.isFinite(request.durationMs) &&
        request.durationMs > 0 &&
        Number.isFinite(request.completedAt) &&
        request.completedAt >= 0 &&
        measured !== null &&
        Number.isFinite(measured) &&
        measured > 0;
    return {
        liveRate,
        average: validAverage ? { rate: measured!, completedAt: request.completedAt } : null,
        pending: canUseLive && liveRate === null,
    };
}
export function combineOutputSpeeds(speeds: readonly SessionOutputSpeed[]): SessionOutputSpeed {
    const liveRates = speeds.flatMap((speed) => (speed.liveRate === null ? [] : [speed.liveRate]));
    return {
        liveRate: liveRates.length ? liveRates.reduce((sum, rate) => sum + rate, 0) : null,
        average: speeds.reduce<SessionOutputSpeed["average"]>((latest, speed) => speed.average && (!latest || speed.average.completedAt > latest.completedAt)
            ? speed.average
            : latest, null),
        pending: speeds.some((speed) => speed.pending),
    };
}
