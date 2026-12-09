import { extractAssistantDirectives, findAssistantDirectivePrefixStart, findMarkdownCodeRanges, findUnclosedAssistantDirectiveStart } from "@/lib/assistantDirectiveParser.js";
type LCodeFileCitationPreviewKind = "docx" | "xlsx" | "pptx" | "pdf" | "video" | "audio";
interface LCodeFileCitation { artifactKind?: string; end: number; path: string; purpose?: string; raw: string; start: number; }
interface LCodeFileCitationDirective {
    artifactKind?: string;
    end: number;
    path?: string;
    purpose?: string;
    raw: string;
    start: number;
}
interface LCodeFileCitationProjection { visibleText: string; }
const ARTIFACT_KIND_TO_PREVIEW_KIND: Readonly<Record<string, Exclude<LCodeFileCitationPreviewKind, "pdf">>> = { audio: "audio", document: "docx", presentation: "pptx", video: "video", workbook: "xlsx", };
const PREVIEW_EXTENSION_TO_KIND: Readonly<Record<string, LCodeFileCitationPreviewKind>> = {
    ".docx": "docx",
    ".flac": "audio",
    ".m4a": "audio",
    ".m4v": "video",
    ".mov": "video",
    ".mp3": "audio",
    ".mp4": "video",
    ".ogg": "audio",
    ".opus": "audio",
    ".pdf": "pdf",
    ".pptx": "pptx",
    ".xlsx": "xlsx",
    ".wav": "audio",
    ".webm": "video",
    ".weba": "audio",
};
const LCODE_FILE_CITATION_DIRECTIVE_NAME = "lcode-file-citation";
const LCODE_FILE_CITATION_SINGLE_COLON_PREFIX_LENGTH = ":lcode".length;
const LCODE_FILE_CITATION_SYNTAX = { allowSingleColon: true, allowSmartQuotes: true, allowTripleColon: true, } as const;
export function extractLCodeFileCitationDirectives(content: string): LCodeFileCitationDirective[] {
    return extractAssistantDirectives(content, LCODE_FILE_CITATION_DIRECTIVE_NAME, LCODE_FILE_CITATION_SYNTAX).map((directive) => ({
        start: directive.start,
        end: directive.end,
        raw: directive.raw,
        ...(directive.parameters?.path?.trim() ? { path: directive.parameters.path.trim() } : {}),
        ...(directive.parameters?.purpose !== undefined
            ? { purpose: directive.parameters.purpose }
            : {}),
        ...(directive.parameters?.artifact_kind !== undefined
            ? { artifactKind: directive.parameters.artifact_kind }
            : {}),
    }));
}
export function extractLCodeFileCitations(content: string): LCodeFileCitation[] {
    return extractLCodeFileCitationDirectives(content).flatMap((directive) => directive.path
        ? [ { ...directive, path: directive.path, }, ]
        : []);
}
export function projectLCodeFileCitations(content: string, options: { streaming: boolean; }): LCodeFileCitationProjection {
    if (!options.streaming || !content)
        return { visibleText: content };
    const protectedRanges = findMarkdownCodeRanges(content);
    const unclosedStart = findUnclosedAssistantDirectiveStart(content, LCODE_FILE_CITATION_DIRECTIVE_NAME, protectedRanges, LCODE_FILE_CITATION_SYNTAX);
    if (unclosedStart === null) {
        const prefixStart = findAssistantDirectivePrefixStart(content, ["code-comment", LCODE_FILE_CITATION_DIRECTIVE_NAME], protectedRanges, {
            minimumSingleColonPrefixLength: LCODE_FILE_CITATION_SINGLE_COLON_PREFIX_LENGTH,
            singleColonDirectiveNames: [LCODE_FILE_CITATION_DIRECTIVE_NAME],
            tripleColonDirectiveNames: [LCODE_FILE_CITATION_DIRECTIVE_NAME],
        });
        return prefixStart === null
            ? { visibleText: content }
            : { visibleText: content.slice(0, prefixStart) };
    }
    return { visibleText: content.slice(0, unclosedStart), };
}
function inferPreviewKindFromPath(path: string): LCodeFileCitationPreviewKind | null {
    const normalizedPath = path.trim().toLowerCase();
    for (const [extension, kind] of Object.entries(PREVIEW_EXTENSION_TO_KIND)) {
        if (normalizedPath.endsWith(extension))
            return kind;
    }
    return null;
}
export function resolveLCodeFileCitationPreviewKind(params: { artifactKind?: string; path: string; }): LCodeFileCitationPreviewKind | null {
    const inferredKind = inferPreviewKindFromPath(params.path);
    if (params.artifactKind === undefined)
        return inferredKind;
    const artifactKind = ARTIFACT_KIND_TO_PREVIEW_KIND[params.artifactKind.trim().toLowerCase()];
    return artifactKind && artifactKind === inferredKind ? artifactKind : null;
}
