import { useMemo } from "react";
import { DiffViewer } from "@/components/ui/diff-viewer.js";
import { HighlightedLightweightDiffPreview } from "@/components/ui/highlighted-lightweight-diff-preview.js";
import { inferCodeLanguage } from "@/lib/codeViewer.js";
import { getPlainTextPatchFallbackLines } from "@/lib/patchDiffPreview.js";
import type { CodePreviewSettings } from "@/store/index.js";
interface PatchFallbackContentProps {
    patch: string;
    codePreviewSettings: CodePreviewSettings;
    resolvedTheme: "light" | "dark";
    sourcePath?: string;
    sourceTitle?: string;
}
export function PatchFallbackContent({ patch, codePreviewSettings, resolvedTheme, sourcePath, sourceTitle, }: PatchFallbackContentProps) {
    const plainTextFallbackLines = useMemo(() => getPlainTextPatchFallbackLines(patch), [patch]);
    const highlightPath = sourcePath ?? sourceTitle;
    const highlightLanguage = useMemo(() => inferCodeLanguage(highlightPath, patch), [highlightPath, patch]);
    const highlightTheme = resolvedTheme === "dark" ? codePreviewSettings.darkTheme : codePreviewSettings.lightTheme;
    if (plainTextFallbackLines) {
        return (<HighlightedLightweightDiffPreview className="h-full" codePreviewSettings={codePreviewSettings} data-patch-plain-text-preview language={highlightLanguage} lines={plainTextFallbackLines} path={highlightPath} theme={highlightTheme}/>);
    }
    return (<DiffViewer patch={patch} diffClassName="block" fontSizePx={codePreviewSettings.fontSizePx} lightTheme={codePreviewSettings.lightTheme} darkTheme={codePreviewSettings.darkTheme} themeType={resolvedTheme}/>);
}
