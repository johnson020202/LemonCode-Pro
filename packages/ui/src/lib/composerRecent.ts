import { modelSelectionSchema, type ModelSelection } from "@lcode/shared/model-selection";
import { submissionModeSchema, type SubmissionMode } from "@lcode/shared/lcode-protocol-v4";
import type { ModelSelectionView } from "@lcode/services";
import { completeNewModelSelection } from "@lcode/provider";
import { logger } from "@/logger.js";
const COMPOSER_RECENT_KEY_PREFIX = "lcode-model-selection-recent-v1";
interface StorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void; }
interface ComposerRecent { readonly modelSelection?: ModelSelection; readonly mode?: SubmissionMode; }
let submissionSequence = 0;
const acceptedSequences = new WeakMap<StorageLike, Map<string, number>>();
function resolveComposerRecentKey(workspacePath: string, workspaceIdentity?: string): string {
    const workspaceKey = workspaceIdentity?.trim() || workspacePath;
    return `${COMPOSER_RECENT_KEY_PREFIX}:${workspaceKey}`;
}
export function readComposerRecent(workspacePath: string, workspaceIdentity?: string, storage: StorageLike | null = browserStorage()): ComposerRecent | null {
    if (!storage)
        return null;
    try {
        const raw = storage.getItem(resolveComposerRecentKey(workspacePath, workspaceIdentity));
        if (!raw)
            return null;
        const record: unknown = JSON.parse(raw);
        if (!record || typeof record !== "object" || Array.isArray(record))
            return null;
        const selection = modelSelectionSchema.safeParse("modelSelection" in record ? record.modelSelection : record);
        const mode = submissionModeSchema.safeParse("mode" in record ? record.mode : undefined);
        if (!selection.success && !mode.success)
            return null;
        return { ...(selection.success ? { modelSelection: selection.data } : {}), ...(mode.success ? { mode: mode.data } : {}), };
    }
    catch {
        return null;
    }
}
export function captureComposerRecentSubmission(workspacePath: string, submission: { readonly modelSelection: ModelSelection; readonly mode: SubmissionMode; }, workspaceIdentity?: string, storage: StorageLike | null = browserStorage()): () => void {
    if (!storage)
        return () => { };
    const key = resolveComposerRecentKey(workspacePath, workspaceIdentity);
    const mode = submissionModeSchema.safeParse(submission.mode);
    const modelSelection = normalizeSparseModelSelection(submission.modelSelection);
    if (!mode.success || !modelSelection) {
        logger.warn("[ComposerRecent] \u6700\u8FD1\u63D0\u4EA4\u914D\u7F6E\u683C\u5F0F\u65E0\u6548\uFF0C\u8DF3\u8FC7\u504F\u597D\u8BB0\u5F55", { workspacePath, workspaceIdentity, });
        return () => { };
    }
    const sequence = ++submissionSequence;
    const recent = { modelSelection, mode: mode.data, };
    let accepted = acceptedSequences.get(storage);
    if (!accepted) {
        accepted = new Map();
        acceptedSequences.set(storage, accepted);
    }
    return () => {
        if (sequence <= (accepted.get(key) ?? 0))
            return;
        accepted.set(key, sequence);
        try {
            storage.setItem(key, JSON.stringify(recent));
        }
        catch (error) {
            logger.warn("[ComposerRecent] \u4FDD\u5B58\u6700\u8FD1\u63D0\u4EA4\u914D\u7F6E\u5931\u8D25", { workspacePath, workspaceIdentity, error, });
        }
    };
}
export function resolveDraftInitialModelSelection(view: ModelSelectionView | null, recent: ModelSelection | null): { readonly selection: ModelSelection | null; readonly invalidated: boolean; } {
    if (!view)
        return { selection: recent, invalidated: false };
    if (recent) {
        const model = findModel(view, recent);
        if (model) {
            return { selection: completeNewModelSelection(view, recent, { speed: "highest" }) ?? null, invalidated: false, };
        }
    }
    const preferred = view.preferredSelection;
    const firstModel = view.providers.flatMap((provider) => provider.models.map((model) => ({ providerId: provider.providerId, modelId: model.modelId })))[0];
    return {
        selection: (preferred && completeNewModelSelection(view, preferred, { speed: "highest" })) ||
            (firstModel && completeNewModelSelection(view, firstModel, { speed: "highest" })) ||
            null,
        invalidated: recent !== null,
    };
}
function findModel(view: ModelSelectionView, selection: ModelSelection) {
    return view.providers
        .find((provider) => provider.providerId === selection.providerId)
        ?.models.find((candidate) => candidate.modelId === selection.modelId);
}
function normalizeSparseModelSelection(selection: ModelSelection): ModelSelection | null {
    const candidate = selection && typeof selection === "object" && !Array.isArray(selection) ? selection : null;
    const options = candidate?.options;
    const normalizedOptions = options ? { ...options } : {};
    const parsed = modelSelectionSchema.safeParse({
        providerId: candidate?.providerId,
        modelId: candidate?.modelId,
        ...(Object.keys(normalizedOptions).length > 0 ? { options: normalizedOptions } : {}),
    });
    return parsed.success ? parsed.data : null;
}
function browserStorage(): StorageLike | null {
    if (typeof window === "undefined")
        return null;
    try {
        return window.localStorage;
    }
    catch {
        return null;
    }
}
