import { SKIP_DOM_SELECTION_TAG, type LexicalEditor } from "lexical";
import { isCoarseTouchDevice } from "@/lib/pickerFocus.js";
import { PROGRAMMATIC_UPDATE_TAG } from "@/lib/editorUpdateTags.js";
export function isEditorSurfaceHidden(element: HTMLElement | null): boolean {
    if (!element ||
        !element.isConnected ||
        element.closest("[inert], [hidden], [aria-hidden=\"true\"]") ||
        element.getClientRects().length === 0)
        return true;
    const view = element.ownerDocument.defaultView;
    for (let current: HTMLElement | null = element; current; current = current.parentElement) {
        const style = view?.getComputedStyle(current);
        if (style?.visibility === "hidden" || style?.opacity === "0")
            return true;
    }
    return false;
}
export function getProgrammaticEditorUpdateTags(editor: Pick<LexicalEditor, "getRootElement">): string[] {
    const root = editor.getRootElement();
    const skipSelection = isEditorSurfaceHidden(root) ||
        (isCoarseTouchDevice() && !root?.contains(root.ownerDocument.activeElement));
    return skipSelection
        ? [PROGRAMMATIC_UPDATE_TAG, SKIP_DOM_SELECTION_TAG]
        : [PROGRAMMATIC_UPDATE_TAG];
}
export function focusEditorIfVisible(editor: Pick<LexicalEditor, "getRootElement" | "focus">): void {
    if (!isEditorSurfaceHidden(editor.getRootElement()))
        editor.focus();
}
