import { useEffect, useRef } from "react";
import type { ShortcutCommandId, LCodeConfigOption } from "@lcode/shared";
import { isShortcutRecordingActive, matchesShortcutBinding, type EffectiveShortcutBindings } from "@/shortcuts/bindings.js";
import { useEffectiveShortcutBindings } from "@/shortcuts/useShortcutBindings.js";
import { logger } from "@/logger.js";
type ChatToolbarShortcutKey = "m" | "ctrlShiftM" | "t" | null;
function getChatToolbarShortcutKey(category: LCodeConfigOption["category"]): ChatToolbarShortcutKey {
    switch (category) {
        case "model":
            return "m";
        case "mode":
            return "ctrlShiftM";
        case "thought_level":
            return "t";
        default:
            return null;
    }
}
export function getNextConfigSelectValue(option: Pick<LCodeConfigOption, "type" | "currentValue" | "options">): string | null {
    if (option.type !== "select" || !option.options?.length) {
        return null;
    }
    const currentValue = String(option.currentValue);
    const currentIndex = option.options.findIndex((candidate) => candidate.value === currentValue);
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % option.options.length;
    return option.options[nextIndex]?.value ?? null;
}
interface ToolbarShortcutKeyboardEvent {
    key: string;
    code?: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    defaultPrevented: boolean;
    repeat: boolean;
    isComposing: boolean;
}
interface ToolbarShortcutState {
    hasAnyOption: boolean;
    toolbarDisabled: boolean;
    modelMenuDisabled: boolean;
    modelOption?: LCodeConfigOption;
    modeOption?: LCodeConfigOption;
    thoughtOption?: LCodeConfigOption;
}
type ToolbarShortcutAction = "openModelMenu" | "cycleSessionMode" | "cycleThoughtLevel";
function resolveToolbarShortcutAction(event: ToolbarShortcutKeyboardEvent, effective: EffectiveShortcutBindings, { hasAnyOption, toolbarDisabled, modelMenuDisabled, modelOption, modeOption, thoughtOption, }: ToolbarShortcutState): ToolbarShortcutAction | null {
    if (!hasAnyOption ||
        toolbarDisabled ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing) {
        return null;
    }
    const candidates: ReadonlyArray<{
        action: ToolbarShortcutAction;
        commandId: ShortcutCommandId;
        expectedKey: ChatToolbarShortcutKey;
        option?: LCodeConfigOption;
        disabled?: boolean;
    }> = [
        {
            action: "openModelMenu",
            commandId: "openModelMenu",
            expectedKey: "m",
            option: modelOption,
            disabled: modelMenuDisabled,
        },
        {
            action: "cycleSessionMode",
            commandId: "cycleSessionMode",
            expectedKey: "ctrlShiftM",
            option: modeOption,
        },
        {
            action: "cycleThoughtLevel",
            commandId: "cycleThoughtLevel",
            expectedKey: "t",
            option: thoughtOption,
        },
    ];
    for (const candidate of candidates) {
        if (candidate.disabled) {
            continue;
        }
        if (!candidate.option ||
            getChatToolbarShortcutKey(candidate.option.category) !== candidate.expectedKey) {
            continue;
        }
        for (const binding of effective[candidate.commandId] ?? []) {
            if (matchesShortcutBinding(event, binding)) {
                return candidate.action;
            }
        }
    }
    return null;
}
export function useToolbarShortcutBindings(params: {
    hasAnyOption: boolean;
    toolbarDisabled: boolean;
    modelMenuDisabled: boolean;
    modelOption?: LCodeConfigOption;
    modeOption?: LCodeConfigOption;
    thoughtOption?: LCodeConfigOption;
    onOpenModelMenu: () => void;
    onCycleSessionMode: () => void;
    onCycleThoughtLevel: () => void;
}) {
    const { hasAnyOption, toolbarDisabled, modelMenuDisabled, modelOption, modeOption, thoughtOption, onOpenModelMenu, onCycleSessionMode, onCycleThoughtLevel, } = params;
    const effectiveBindings = useEffectiveShortcutBindings();
    const effectiveRef = useRef(effectiveBindings);
    effectiveRef.current = effectiveBindings;
    useEffect(() => {
        if (!hasAnyOption) {
            return;
        }
        function handleWindowKeydown(event: KeyboardEvent) {
            if (isShortcutRecordingActive()) {
                return;
            }
            const state = {
                hasAnyOption,
                toolbarDisabled,
                modelMenuDisabled,
                modelOption,
                modeOption,
                thoughtOption,
            };
            const action = resolveToolbarShortcutAction(event, effectiveRef.current, state);
            if (!action) {
                const openModelMenuBound = (effectiveRef.current.openModelMenu ?? []).some((binding) => matchesShortcutBinding(event, binding));
                if (openModelMenuBound) {
                    logger.debug("[V4ComposerToolbar] \u6A21\u578B\u83DC\u5355\u70ED\u952E\u672A\u6253\u5F00\u6A21\u578B\u83DC\u5355", {
                        hasModelOption: Boolean(modelOption),
                        shortcutKey: getChatToolbarShortcutKey(modelOption?.category),
                        modelMenuDisabled,
                    });
                }
                return;
            }
            event.preventDefault();
            if (action === "openModelMenu") {
                logger.debug("[V4ComposerToolbar] Ctrl+M \u6253\u5F00\u6A21\u578B\u83DC\u5355");
                onOpenModelMenu();
                return;
            }
            if (action === "cycleSessionMode") {
                onCycleSessionMode();
                return;
            }
            if (action === "cycleThoughtLevel") {
                onCycleThoughtLevel();
            }
        }
        window.addEventListener("keydown", handleWindowKeydown, true);
        return () => {
            window.removeEventListener("keydown", handleWindowKeydown, true);
        };
    }, [
        hasAnyOption,
        toolbarDisabled,
        modelMenuDisabled,
        modeOption,
        modelOption,
        onOpenModelMenu,
        onCycleSessionMode,
        onCycleThoughtLevel,
        thoughtOption,
    ]);
}
