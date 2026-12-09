export interface PendingTerminalInputFallback { handled: boolean; text: string; }
export interface TerminalInputFallbackKeydownCandidate {
    kind: "text" | "imeCommit";
    text: string | null;
    eventTimeStamp: number;
    recordedAt: number;
}
export interface TerminalInputFallbackHandledData {
    consumed: boolean;
    data: string;
    keydownEventTimeStamp: number;
    kind: "text" | "imeCommit" | "recentData";
    recordedAt: number;
}
export function createPendingTerminalInputFallback(text: string): PendingTerminalInputFallback {
    return { handled: false, text, };
}
function isPlainTerminalInputData(data: string): boolean {
    return Array.from(data).every((char) => {
        const code = char.codePointAt(0);
        return code !== undefined && code >= 32 && code !== 127;
    });
}
function getPlainTerminalInputText(data: string): string | null {
    if (data.includes("\u001B")) {
        return null;
    }
    let text = "";
    for (const char of Array.from(data)) {
        const code = char.codePointAt(0);
        if (code !== undefined && code >= 32 && code !== 127) {
            text += char;
        }
    }
    return text.length > 0 ? text : null;
}
function getHandledFallbackData(params: { candidate: TerminalInputFallbackKeydownCandidate; data: string; }): string | null {
    if (params.candidate.kind === "imeCommit") {
        return getPlainTerminalInputText(params.data);
    }
    if (!isPlainTerminalInputData(params.data) || params.candidate.text !== params.data) {
        return null;
    }
    return params.data;
}
export function createTerminalInputFallbackKeydownCandidate(params: { eventTimeStamp: number; key: string; now: number; }): TerminalInputFallbackKeydownCandidate | null {
    if (params.key === "Enter" || params.key === "Process") {
        return { eventTimeStamp: params.eventTimeStamp, kind: "imeCommit", recordedAt: params.now, text: null, };
    }
    if (params.key.length !== 1 || !isPlainTerminalInputData(params.key)) {
        return null;
    }
    return { eventTimeStamp: params.eventTimeStamp, kind: "text", recordedAt: params.now, text: params.key, };
}
export function markTerminalInputFallbackHandled(pending: readonly PendingTerminalInputFallback[], data: string): void {
    const handledText = isPlainTerminalInputData(data) ? data : getPlainTerminalInputText(data);
    if (!handledText) {
        return;
    }
    let remainingData = handledText;
    for (const item of pending) {
        if (item.handled || item.text.length === 0) {
            continue;
        }
        const index = remainingData.indexOf(item.text);
        if (index === -1) {
            continue;
        }
        item.handled = true;
        remainingData = remainingData.slice(0, index) + remainingData.slice(index + item.text.length);
    }
}
export function recordTerminalInputFallbackHandledData(params: {
    candidate: TerminalInputFallbackKeydownCandidate | null;
    data: string;
    history: readonly TerminalInputFallbackHandledData[];
    maxAgeMs: number;
    now: number;
}): { history: TerminalInputFallbackHandledData[]; usedCandidate: boolean; } {
    const retainedHistory = params.history.filter((item) => params.now - item.recordedAt <= params.maxAgeMs);
    const candidate = params.candidate;
    if (!candidate || params.now - candidate.recordedAt > params.maxAgeMs) {
        return { history: retainedHistory, usedCandidate: false, };
    }
    const data = getHandledFallbackData({ candidate, data: params.data });
    if (!data) {
        return { history: retainedHistory, usedCandidate: false, };
    }
    return {
        history: [
            ...retainedHistory,
            {
                consumed: false,
                data,
                keydownEventTimeStamp: candidate.eventTimeStamp,
                kind: candidate.kind,
                recordedAt: params.now,
            },
        ],
        usedCandidate: true,
    };
}
export function recordTerminalInputFallbackRecentData(params: { data: string; history: readonly TerminalInputFallbackHandledData[]; maxAgeMs: number; now: number; }): TerminalInputFallbackHandledData[] {
    const retainedHistory = params.history.filter((item) => params.now - item.recordedAt <= params.maxAgeMs);
    const data = isPlainTerminalInputData(params.data)
        ? params.data
        : getPlainTerminalInputText(params.data);
    if (!data) {
        return retainedHistory;
    }
    return [
        ...retainedHistory,
        {
            consumed: false,
            data,
            keydownEventTimeStamp: params.now,
            kind: "recentData",
            recordedAt: params.now,
        },
    ];
}
export function consumeTerminalInputFallbackHandledData(params: {
    history: readonly TerminalInputFallbackHandledData[];
    inputEventTimeStamp: number;
    maxAgeMs: number;
    maxInputDelayMs: number;
    now: number;
    pending: PendingTerminalInputFallback;
}): void {
    const matched = params.history.find((item) => !item.consumed &&
        params.now - item.recordedAt <= params.maxAgeMs &&
        params.pending.text === item.data &&
        (item.kind === "recentData"
            ? params.now - item.recordedAt <= params.maxInputDelayMs
            : params.inputEventTimeStamp >= item.keydownEventTimeStamp &&
                params.inputEventTimeStamp - item.keydownEventTimeStamp <=
                    (item.kind === "imeCommit" ? params.maxAgeMs : params.maxInputDelayMs)));
    if (!matched) {
        return;
    }
    matched.consumed = true;
    params.pending.handled = true;
}
export function resolveTerminalInputFallbackAction(params: { pending: PendingTerminalInputFallback; textareaValue: string; }): { shouldClearTextarea: boolean; shouldWrite: boolean; } {
    const hasTextareaValue = params.textareaValue.length > 0;
    const shouldWrite = !params.pending.handled && hasTextareaValue;
    return { shouldClearTextarea: hasTextareaValue && (params.pending.handled || shouldWrite), shouldWrite, };
}
