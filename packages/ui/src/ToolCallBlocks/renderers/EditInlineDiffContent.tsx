import { memo, useMemo } from "react";
import type { BundledTheme } from "shiki";
import { buildHighlightedLightweightDiffCode, getHighlightedLightweightDiffLine, HighlightedLightweightDiffPreview } from "@/components/ui/highlighted-lightweight-diff-preview.js";
import { inferCodeLanguage, type PatchCodeViewerSource } from "@/lib/codeViewer.js";
import { getPlainTextPatchPreviewLines } from "@/lib/patchDiffPreview.js";
import type { CodePreviewSettings } from "@/lib/codePreviewSettings.js";
import { DEFAULT_CODE_PREVIEW_SETTINGS } from "@/lib/codePreviewSettings.js";
import { resolveTheme } from "@/useTheme.js";
import type { Theme } from "@/useTheme.js";
export { buildHighlightedLightweightDiffCode as buildInlineDiffHighlightCode, getHighlightedLightweightDiffLine as getInlineDiffHighlightLine };
function resolveInlineDiffHighlightTheme(theme: Theme | undefined, codePreviewSettings: CodePreviewSettings): BundledTheme {
    if (theme === undefined) {
        return codePreviewSettings.lightTheme;
    }
    if (theme === "system") {
        if (typeof window !== "undefined") {
            return window.matchMedia("(prefers-color-scheme: dark)").matches
                ? codePreviewSettings.darkTheme
                : codePreviewSettings.lightTheme;
        }
        return codePreviewSettings.lightTheme;
    }
    return resolveTheme(theme) === "dark"
        ? codePreviewSettings.darkTheme
        : codePreviewSettings.lightTheme;
}
export const EditInlineDiffContent = memo(function EditInlineDiffContent({ preview, theme = "system", codePreviewSettings = DEFAULT_CODE_PREVIEW_SETTINGS, }: { preview: PatchCodeViewerSource; theme?: Theme; codePreviewSettings?: CodePreviewSettings; }) {
    const previewLines = useMemo(() => getPlainTextPatchPreviewLines(preview.patch), [preview.patch]);
    const highlightLanguage = useMemo(() => inferCodeLanguage(preview.path ?? preview.title, preview.patch), [preview.patch, preview.path, preview.title]);
    const highlightTheme = useMemo(() => resolveInlineDiffHighlightTheme(theme, codePreviewSettings), [codePreviewSettings, theme]);
    return (<div className="space-y-3">
      <div className="mb-2 max-h-60 overflow-auto rounded-xl border border-border bg-card" data-inline-diff-preview>
        
        <HighlightedLightweightDiffPreview className="h-full bg-card" codePreviewSettings={codePreviewSettings} data-inline-diff-highlight-language={highlightLanguage} data-inline-diff-highlight-theme={highlightTheme} language={highlightLanguage} lines={previewLines} path={preview.path ?? preview.title} theme={highlightTheme}/>
      </div>
    </div>);
});
EditInlineDiffContent.displayName = "EditInlineDiffContent";
