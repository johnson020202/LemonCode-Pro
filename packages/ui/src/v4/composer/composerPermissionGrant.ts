import type { V4ComposerDraft } from "@/v4/composer/composerDraftStore.js";
import type { SessionConfigState } from "@lcode/shared/lcode-protocol-v4";
export function applyComposerPermissionGrant(draft: V4ComposerDraft, grant: SessionConfigState["permissionGrant"]): V4ComposerDraft {
    if (!grant || draft.lastPermissionGrantId === grant.interactionId)
        return draft;
    return { ...draft, mode: "yolo", lastPermissionGrantId: grant.interactionId };
}
