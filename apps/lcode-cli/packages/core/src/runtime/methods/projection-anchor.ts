import type { MessageAnchorOrigin, MessageProjectionAnchor, SyntheticUserMessageSource, TraceContext } from "../deps.js";
export function buildProjectionAnchor(traceContext: TraceContext, origin?: MessageAnchorOrigin, sourceCommandId?: string): MessageProjectionAnchor | undefined {
    if (traceContext.turnId === undefined && origin === undefined && sourceCommandId === undefined) {
        return undefined;
    }
    return {
        ...(traceContext.turnId ? { turnId: traceContext.turnId } : {}),
        ...(origin ? { origin } : {}),
        ...(sourceCommandId ? { sourceCommandId } : {}),
    };
}
export function mapSyntheticSourceToAnchorOrigin(source: SyntheticUserMessageSource): MessageAnchorOrigin {
    switch (source) {
        case "background_task":
        case "subagent":
            return "backgroundResult";
        case "goal-continuation":
            return "goalContinuation";
        default:
            return "synthetic";
    }
}
