import { type LCodeSessionInfo, type LCodeSessionKind, type LCodeSessionSettingsState, type LCodeWorkspaceRef } from "@lcode/shared";
import { type SessionInfo, type SessionProjection } from "@lcode/contracts";
import type { LCodeApp } from "../app/types.js";
import { formatProtocolModelSelection, optionalModelSelectionFromString } from "./model-mapper.js";
import { positiveInteger } from "./session-mapper-values.js";
import { mapSessionGoal } from "./session-goal-timeline.js";
export async function mapSessionSettings(app: LCodeApp, options: { currentModelContextWindow?: number; modelAvailability?: "all" | "current"; } = {}): Promise<LCodeSessionSettingsState> {
    const thoughtLevels = app.listThoughtLevels();
    const rawCurrentThoughtLevel = app.getThoughtLevel();
    const currentThoughtLevel = rawCurrentThoughtLevel && thoughtLevels.includes(rawCurrentThoughtLevel)
        ? rawCurrentThoughtLevel
        : undefined;
    const rawDefaultThoughtLevel = app.getDefaultThoughtLevel();
    const defaultThoughtLevel = rawDefaultThoughtLevel && thoughtLevels.includes(rawDefaultThoughtLevel)
        ? rawDefaultThoughtLevel
        : undefined;
    const currentModel = app.getModel();
    const currentModelOption = app.getCurrentModelOption?.();
    const availableModels = options.modelAvailability === "current"
        ? currentModelOption
            ? [
                {
                    ...currentModelOption,
                    contextWindow: positiveInteger(options.currentModelContextWindow) ??
                        currentModelOption.contextWindow,
                },
            ]
            : app
                .listModels()
                .filter((candidate) => formatProtocolModelSelection(candidate.ref) === currentModel)
        : app.listModels();
    return {
        mode: { current: app.getMode(), },
        model: {
            available: availableModels,
            current: app.runtime.getSessionModelSelection(),
            lastUsed: optionalModelSelectionFromString(currentModel),
        },
        permission: { mode: app.getMode(), },
        thoughtLevel: {
            available: thoughtLevels.map((level) => ({ label: level, value: level })),
            current: currentThoughtLevel,
            ...(defaultThoughtLevel ? { defaultLevel: defaultThoughtLevel } : {}),
            enabled: thoughtLevels.length > 0,
        },
    };
}
export function mapSessionInfo(input: {
    app?: Pick<LCodeApp, "getMode" | "getModel" | "sessionId" | "traceId">;
    fallbackCreatedAt?: number;
    fallbackUpdatedAt?: number;
    projection?: SessionProjection;
    session?: SessionInfo | null;
    taskType?: SessionInfo["taskType"];
    parentSessionId?: string;
    workspace: LCodeWorkspaceRef;
}): LCodeSessionInfo {
    const sessionId = String(input.session?.id ?? input.app?.sessionId ?? "unknown");
    const createdAt = input.session?.time.created ??
        input.fallbackCreatedAt ??
        input.projection?.createdAt.getTime() ??
        Date.now();
    const updatedAt = input.session?.time.updated ??
        input.fallbackUpdatedAt ??
        input.projection?.updatedAt.getTime() ??
        createdAt;
    return {
        archivedAt: input.session?.time.archived,
        createdAt,
        mode: input.projection?.mode ?? input.app?.getMode?.() ?? "build",
        model: input.app ? optionalModelSelectionFromString(input.app.getModel()) : undefined,
        parentSessionId: input.session?.parentID ?? input.parentSessionId,
        traceId: input.session?.traceID ?? input.app?.traceId,
        sessionId,
        sessionKind: (input.session?.taskType ?? input.taskType ?? "interactive") as LCodeSessionKind,
        status: input.projection?.status ?? "idle",
        target: mapSessionGoal(input.projection?.target),
        title: input.session?.title ?? "",
        titleSource: input.session?.titleSource,
        updatedAt,
        workspace: input.workspace,
    };
}
