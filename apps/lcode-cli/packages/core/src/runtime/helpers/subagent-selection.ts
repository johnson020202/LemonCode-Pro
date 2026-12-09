import { createCoreError, CoreErrorType, type ModelSelection } from "../deps.js";
import { cloneModelSelection } from "../model-selection.js";
import type { EffectiveModelSelectionResult } from "@lcode/shared/model-selection";
const SUBAGENT_SELECTION_MESSAGES = {
    "selection-missing": "No model selected / \u672A\u9009\u62E9\u6A21\u578B",
    "account-connection-unavailable": "Account connection unavailable / \u5F53\u524D\u8D26\u53F7\u8FDE\u63A5\u4E0D\u53EF\u7528",
    "provider-not-found": "Provider unavailable / \u4F9B\u5E94\u5546\u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u7528",
    "model-not-found": "Model unavailable / \u6A21\u578B\u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u7528",
    "reasoning-level-missing": "No reasoning level selected / \u672A\u9009\u62E9\u601D\u8003\u6863\u4F4D",
    "reasoning-level-not-supported": "Reasoning level unsupported / \u4E0D\u652F\u6301\u6240\u9009\u601D\u8003\u6863\u4F4D",
    "speed-missing": "No model speed selected / \u672A\u9009\u62E9\u6A21\u578B\u901F\u5EA6",
    "speed-not-supported": "Model speed unsupported / \u4E0D\u652F\u6301\u6240\u9009\u6A21\u578B\u901F\u5EA6",
} satisfies Record<NonNullable<EffectiveModelSelectionResult["selectionIssue"]>, string>;
export function resolveSubagentSelection(input: {
    profileSelection?: ModelSelection | null;
    parentSelection?: ModelSelection | null;
    overrideSelection?: ModelSelection;
    resolveSelection?: (selection: ModelSelection) => EffectiveModelSelectionResult;
}): { hasConcreteModel: boolean; selection: ModelSelection; } {
    const explicit = input.profileSelection;
    const result: EffectiveModelSelectionResult = input.overrideSelection
        ? { effectiveSelection: input.overrideSelection }
        : explicit
            ? input.resolveSelection
                ? input.resolveSelection(cloneModelSelection(explicit))
                : { effectiveSelection: explicit }
            : { effectiveSelection: input.parentSelection ?? null };
    if (!result.effectiveSelection || result.selectionIssue) {
        const reason = result.selectionIssue ?? "selection-missing";
        const requested = input.overrideSelection ?? explicit ?? input.parentSelection;
        const identity = requested ? `; selection=${requested.providerId}/${requested.modelId}` : "";
        throw createCoreError(CoreErrorType.ConfigurationError, `Cannot start subagent: ${SUBAGENT_SELECTION_MESSAGES[reason]} [reason=${reason}${identity}]`, {
            recoverable: true,
            context: {
                selectionIssue: reason,
                reason,
                ...(result.effectiveSelection
                    ? {
                        providerId: result.effectiveSelection.providerId,
                        modelId: result.effectiveSelection.modelId,
                    }
                    : {}),
            },
        });
    }
    return { hasConcreteModel: explicit != null, selection: cloneModelSelection(result.effectiveSelection), };
}
