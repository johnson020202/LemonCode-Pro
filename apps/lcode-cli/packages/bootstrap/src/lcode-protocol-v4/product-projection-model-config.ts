import type { ProductProjectionState, SessionConfigSeed, SessionUsageSeed } from "./product-projection-state.js";
import type { SessionEvent, ModelSelectedPayload } from "@lcode/contracts";
import type { ConversationDelta } from "@lcode/shared/lcode-protocol-v4";
import { HYDRATION_TRACE_ID } from "./projection-state.js";
type SeedConfigHost = Pick<ProductProjectionState, "snapshot" | "configModelTouchedByEvent" | "configThoughtLevelsTouchedByEvent" | "configModeTouchedByEvent">;
type SeedUsageHost = Pick<ProductProjectionState, "snapshot" | "contextWindowState">;
type ModelSelectedHost = Pick<ProductProjectionState, "snapshot" | "contextWindowState" | "lastTurnModel" | "configModelTouchedByEvent" | "configThoughtLevelsTouchedByEvent">;
export function seedConfig(host: SeedConfigHost, seed: SessionConfigSeed): void {
    if (seed.executionWorkspace) {
        host.snapshot = { ...host.snapshot, executionWorkspace: { ...seed.executionWorkspace } };
    }
    const config = { ...host.snapshot.config };
    let changed = false;
    if (!config.permissionGrant && seed.permissionGrant) {
        config.permissionGrant = seed.permissionGrant;
        changed = true;
    }
    if (!host.configModelTouchedByEvent) {
        if (Object.hasOwn(seed, "modelSelection") &&
            !sameSparseModelSelection(config.modelSelection, seed.modelSelection)) {
            config.modelSelection = seed.modelSelection
                ? cloneSparseModelSelection(seed.modelSelection)
                : undefined;
            changed = true;
        }
        if (seed.provider !== undefined && config.provider !== seed.provider) {
            config.provider = seed.provider;
            changed = true;
        }
        if (seed.model !== undefined && config.model !== seed.model) {
            config.model = seed.model;
            changed = true;
        }
        if (seed.thought !== undefined && config.thought !== seed.thought) {
            config.thought = seed.thought;
            changed = true;
        }
    }
    const seedThoughtLevels = seed.thoughtLevels;
    if (!host.configThoughtLevelsTouchedByEvent &&
        seedThoughtLevels !== undefined &&
        (config.thoughtLevels.length !== seedThoughtLevels.length ||
            config.thoughtLevels.some((value, index) => value !== seedThoughtLevels[index]))) {
        config.thoughtLevels = [...seedThoughtLevels];
        changed = true;
    }
    if (!host.configModeTouchedByEvent && seed.mode && config.mode !== seed.mode) {
        config.mode = seed.mode;
        changed = true;
    }
    if (!host.configModeTouchedByEvent &&
        seed.planEnabled !== undefined &&
        config.planEnabled !== seed.planEnabled) {
        config.planEnabled = seed.planEnabled;
        changed = true;
    }
    if (changed) {
        host.snapshot = { ...host.snapshot, config };
    }
}
export function seedUsage(host: SeedUsageHost, seed: SessionUsageSeed): void {
    const current = host.snapshot.usage;
    const currentContextWindow = current.contextWindow;
    if (current.cumulative.inputTokens > 0 || current.cumulative.outputTokens > 0)
        return;
    if (currentContextWindow) {
        host.contextWindowState.usedTokens = currentContextWindow.usedTokens;
    }
    if (host.contextWindowState.usedTokens > 0) {
        return;
    }
    const seededContextWindow = seed.contextWindow;
    if (!Number.isFinite(seededContextWindow.usedTokens) || seededContextWindow.usedTokens <= 0) {
        if (seed.cumulative) {
            host.snapshot = { ...host.snapshot, usage: { ...current, cumulative: { ...current.cumulative, ...seed.cumulative } }, };
        }
        return;
    }
    const cumulative = {
        inputTokens: seed.cumulative?.inputTokens ?? current.cumulative.inputTokens,
        outputTokens: seed.cumulative?.outputTokens ?? current.cumulative.outputTokens,
        cacheReadTokens: seed.cumulative?.cacheReadTokens ?? current.cumulative.cacheReadTokens,
        cacheWriteTokens: seed.cumulative?.cacheWriteTokens ?? current.cumulative.cacheWriteTokens,
    };
    if (host.contextWindowState.touchedByEvent) {
        host.contextWindowState.usedTokens = seededContextWindow.usedTokens;
        host.snapshot = {
            ...host.snapshot,
            usage: {
                ...current,
                contextWindow: currentContextWindow
                    ? { ...currentContextWindow, usedTokens: seededContextWindow.usedTokens, }
                    : null,
                cumulative,
            },
        };
        return;
    }
    if (seededContextWindow.maxTokens !== null &&
        (!Number.isFinite(seededContextWindow.maxTokens) || seededContextWindow.maxTokens <= 0)) {
        return;
    }
    host.contextWindowState.usedTokens = seededContextWindow.usedTokens;
    host.contextWindowState.maxTokens = seededContextWindow.maxTokens;
    host.snapshot = {
        ...host.snapshot,
        usage: {
            ...current,
            contextWindow: seededContextWindow.maxTokens === null
                ? null
                : { ...seededContextWindow, maxTokens: seededContextWindow.maxTokens },
            cumulative,
        },
    };
}
export function onModelSelected(host: ModelSelectedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as ModelSelectedPayload;
    if (payload.previousModelSelection === null) {
        host.lastTurnModel = { kind: "sourceLess" };
    }
    const prev = host.snapshot.config;
    const provider = payload.modelSelection.providerId;
    const model = payload.modelSelection.modelId;
    const thought = payload.effectiveReasoningLevel ?? payload.modelSelection.options?.reasoningLevel ?? "";
    const modelSelection = cloneSparseModelSelection(payload.modelSelection);
    const thoughtLevels = payload.supportedThoughtLevels
        ? [...payload.supportedThoughtLevels]
        : prev.thoughtLevels;
    const contextWindow = payload.contextWindow === null
        ? null
        : payload.contextWindow !== undefined
            ? positiveInteger(payload.contextWindow, 0) || undefined
            : undefined;
    if (contextWindow !== undefined) {
        host.contextWindowState.touchedByEvent = true;
        host.contextWindowState.maxTokens =
            contextWindow !== null && contextWindow > 0 ? contextWindow : null;
    }
    const previousContextWindow = host.snapshot.usage.contextWindow;
    if (previousContextWindow) {
        host.contextWindowState.usedTokens = previousContextWindow.usedTokens;
    }
    const contextWindowChanged = contextWindow !== undefined &&
        (contextWindow === null
            ? previousContextWindow !== null
            : previousContextWindow === null || previousContextWindow.maxTokens !== contextWindow);
    if (String(event.traceId) !== HYDRATION_TRACE_ID) {
        host.configModelTouchedByEvent = true;
        if (payload.supportedThoughtLevels !== undefined) {
            host.configThoughtLevelsTouchedByEvent = true;
        }
    }
    const configChanged = !(prev.provider === provider &&
        prev.model === model &&
        sameSparseModelSelection(prev.modelSelection, modelSelection) &&
        prev.thought === thought &&
        prev.thoughtLevels.length === thoughtLevels.length &&
        prev.thoughtLevels.every((value, index) => value === thoughtLevels[index]));
    const modelTransition = payload.origin === "registryFallback" &&
        payload.previousModelSelection != null &&
        (payload.previousModelSelection.providerId !== provider ||
            payload.previousModelSelection.modelId !== model)
        ? {
            eventId: String(event.id),
            origin: payload.origin,
            from: { provider: payload.previousModelSelection.providerId, model: payload.previousModelSelection.modelId, },
            to: { provider, model },
        }
        : undefined;
    if (!configChanged && !contextWindowChanged && modelTransition === undefined) {
        return [];
    }
    return [
        {
            op: "state.updated",
            patch: {
                ...(configChanged
                    ? { config: { ...prev, modelSelection, provider, model, thought, thoughtLevels } }
                    : {}),
                ...(modelTransition ? { modelTransition } : {}),
                ...(contextWindowChanged
                    ? {
                        usage: {
                            ...host.snapshot.usage,
                            contextWindow: contextWindow === null
                                ? null
                                : previousContextWindow
                                    ? { ...previousContextWindow, maxTokens: contextWindow }
                                    : {
                                        usedTokens: host.contextWindowState.usedTokens,
                                        maxTokens: contextWindow,
                                        autoCompactThresholdTokens: null,
                                    },
                        },
                    }
                    : {}),
            },
        },
    ];
}
function cloneSparseModelSelection(selection: ModelSelectedPayload["modelSelection"]): ModelSelectedPayload["modelSelection"] {
    return {
        providerId: selection.providerId,
        modelId: selection.modelId,
        ...(selection.options ? { options: { ...selection.options } } : {}),
    };
}
function sameSparseModelSelection(left: ModelSelectedPayload["modelSelection"] | undefined, right: ModelSelectedPayload["modelSelection"] | undefined): boolean {
    if (!left || !right)
        return left === right;
    return (left.providerId === right.providerId &&
        left.modelId === right.modelId &&
        left.options?.reasoningLevel === right.options?.reasoningLevel &&
        left.options?.speed === right.options?.speed);
}
export function positiveInteger(value: number, fallback: number): number {
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}
