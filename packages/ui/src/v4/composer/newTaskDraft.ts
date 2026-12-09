import type { ModelSelectionView } from "@lcode/services";
import { readComposerRecent, resolveDraftInitialModelSelection } from "@/lib/composerRecent.js";
import { persistV4ComposerDraft, readV4ComposerDraft, V4_DRAFT_SCOPE_ROOT, type V4ComposerDraft } from "@/v4/composer/composerDraftStore.js";
export function initializeNewTaskDraft(draft: V4ComposerDraft, workspacePath: string, workspaceIdentity: string | undefined, view: ModelSelectionView): V4ComposerDraft {
    const recent = readComposerRecent(workspacePath, workspaceIdentity);
    const resolved = resolveDraftInitialModelSelection(view, recent?.modelSelection ?? null);
    return {
        ...draft,
        initializeFromNewTask: undefined,
        mode: recent?.mode === "plan" ? "build" : (recent?.mode ?? "build"),
        planEnabled: false,
        modelSelection: resolved.selection ?? undefined,
    };
}
export function refreshUneditedNewTaskDefaults(draft: V4ComposerDraft, view: ModelSelectionView): V4ComposerDraft {
    if (draft.modelSelectionEdited || draft.text.trim())
        return draft;
    const resolved = resolveDraftInitialModelSelection(view, draft.modelSelection ?? null);
    const next = resolved.selection;
    if (!next ||
        (draft.modelSelection &&
            (next.providerId !== draft.modelSelection.providerId ||
                next.modelId !== draft.modelSelection.modelId)) ||
        (next.options?.reasoningLevel === draft.modelSelection?.options?.reasoningLevel &&
            next.options?.speed === draft.modelSelection?.options?.speed))
        return draft;
    return { ...draft, modelSelection: next };
}
export function seedImportedSessionDraft(result: { workspacePath: string; workspaceIdentity?: string; sessionId: string; reused: boolean; }): void {
    const { workspacePath, workspaceIdentity, sessionId, reused } = result;
    if (reused || readV4ComposerDraft(workspacePath, workspaceIdentity, sessionId))
        return;
    const root = readV4ComposerDraft(workspacePath, workspaceIdentity, V4_DRAFT_SCOPE_ROOT);
    persistV4ComposerDraft(workspacePath, workspaceIdentity, sessionId, root?.mode
        ? {
            text: "",
            mode: root.mode,
            planEnabled: root.planEnabled ?? false,
            modelSelection: root.modelSelection,
        }
        : { text: "", initializeFromNewTask: true });
}
