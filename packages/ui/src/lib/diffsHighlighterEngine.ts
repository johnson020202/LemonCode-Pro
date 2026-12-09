import type { HighlighterTypes } from "@pierre/diffs";
import type { WorkerInitializationRenderOptions } from "@pierre/diffs/react";
import type { BundledTheme } from "shiki";
export const DIFFS_PREFERRED_HIGHLIGHTER: HighlighterTypes = "shiki-wasm";
interface DiffsHighlighterThemeSettings { lightTheme: BundledTheme; darkTheme: BundledTheme; }
export function createDiffsWorkerHighlighterOptions(settings: DiffsHighlighterThemeSettings): WorkerInitializationRenderOptions {
    return {
        theme: { light: settings.lightTheme, dark: settings.darkTheme, },
        lineDiffType: "word-alt",
        maxLineDiffLength: 1000,
        tokenizeMaxLineLength: 1000,
        useTokenTransformer: false,
        preferredHighlighter: DIFFS_PREFERRED_HIGHLIGHTER,
    };
}
