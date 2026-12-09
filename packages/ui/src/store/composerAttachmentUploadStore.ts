import { create } from "zustand";
import type { AttachmentRef } from "@lcode/shared/lcode-protocol-v4";
import { shouldExposeE2EStoreBridge } from "@/lib/e2eStoreBridge.js";
import { revokeChatComposerAttachment } from "@/lib/chatAttachments.js";
import type { ChatComposerAttachment } from "@/lib/chatAttachments.js";
export type ComposerAttachmentUploadStatus = "waitingSession" | "queued" | "uploading" | "committing" | "ready" | "failed";
export interface ComposerAttachmentUploadItem extends ChatComposerAttachment {
    referenceOwnership: "composer" | "session";
    uploadStatus: ComposerAttachmentUploadStatus;
    uploadProgress: number;
    uploadError?: string;
    uploadErrorKind?: "transient" | "permanent" | "runtimeRestarted";
    attachmentRef?: AttachmentRef;
    operationId: string;
    autoRetryCount: number;
    runtimeRebuildRetryCount: number;
    staged: boolean;
    adopted: boolean;
    showComplete: boolean;
    localZeroCopy: boolean;
}
interface ComposerAttachmentUploadStoreState { scopes: Record<string, ComposerAttachmentUploadItem[]>; }
export const useComposerAttachmentUploadStore = create<ComposerAttachmentUploadStoreState>()(() => ({ scopes: {} }));
declare global {
    interface Window {
        __lcodeComposerAttachmentUploadStoreE2E?: typeof useComposerAttachmentUploadStore;
        __lcodeCurrentComposerAttachmentScopeKeyE2E?: string;
    }
}
if (shouldExposeE2EStoreBridge()) {
    window.__lcodeComposerAttachmentUploadStoreE2E = useComposerAttachmentUploadStore;
}
export function exposeComposerAttachmentScopeKeyForE2E(scopeKey: string): void {
    if (window.__lcodeComposerAttachmentUploadStoreE2E) {
        window.__lcodeCurrentComposerAttachmentScopeKeyE2E = scopeKey;
    }
}
export function readComposerAttachmentScope(scopeKey: string): ComposerAttachmentUploadItem[] {
    return useComposerAttachmentUploadStore.getState().scopes[scopeKey] ?? [];
}
export function updateComposerAttachmentScope(scopeKey: string, update: (current: ComposerAttachmentUploadItem[]) => ComposerAttachmentUploadItem[]): void {
    useComposerAttachmentUploadStore.setState((state) => {
        const next = update(state.scopes[scopeKey] ?? []);
        if (next.length === 0) {
            const { [scopeKey]: _removed, ...remainingScopes } = state.scopes;
            return { scopes: remainingScopes };
        }
        return { scopes: { ...state.scopes, [scopeKey]: next, }, };
    });
}
const scopeClearers = new Map<string, Set<() => void>>();
export function registerComposerAttachmentScopeClearer(scopeKey: string, clear: () => void): () => void {
    const clearers = scopeClearers.get(scopeKey) ?? new Set();
    clearers.add(clear);
    scopeClearers.set(scopeKey, clearers);
    return () => {
        clearers.delete(clear);
        if (!clearers.size)
            scopeClearers.delete(scopeKey);
    };
}
export function discardComposerAttachmentScope(scopeKey: string): void {
    for (const clear of scopeClearers.get(scopeKey) ?? [])
        clear();
    for (const item of readComposerAttachmentScope(scopeKey))
        revokeChatComposerAttachment(item);
    updateComposerAttachmentScope(scopeKey, () => []);
}
