import type { SessionEvent } from "@lcode/contracts";
export const readRuntimeFunction = (source: unknown, key: string): ((...args: never[]) => unknown) | undefined => {
    if (!source || typeof source !== "object")
        return undefined;
    const value = (source as Record<string, unknown>)[key];
    return typeof value === "function" ? (value as (...args: never[]) => unknown) : undefined;
};
type RuntimeEventSubscriber = (sink: { onSessionEvent: (event: SessionEvent) => void; }) => () => void;
export const readRuntimeEventSubscriber = (runtime: unknown): RuntimeEventSubscriber | undefined => {
    const subscribe = readRuntimeFunction(runtime, "subscribeEvents");
    if (!subscribe)
        return undefined;
    return (sink) => {
        const detach = (subscribe as (s: unknown) => unknown).call(runtime, sink);
        return typeof detach === "function" ? (detach as () => void) : () => undefined;
    };
};
