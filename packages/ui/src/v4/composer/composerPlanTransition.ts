import type { V4ComposerDraft } from "@/v4/composer/composerDraftStore.js";
import type { SessionConfigState } from "@lcode/shared/lcode-protocol-v4";
export function applyComposerPlanTransition(draft: V4ComposerDraft, transition: SessionConfigState["planTransition"]): V4ComposerDraft {
    if (!transition || draft.lastPlanTransitionId === transition.toolCallId)
        return draft;
    return { ...draft, lastPlanTransitionId: transition.toolCallId, planEnabled: transition.planEnabled, };
}
