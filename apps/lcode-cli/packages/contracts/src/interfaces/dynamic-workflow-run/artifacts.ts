export interface DynamicWorkflowRunArtifactVersion {
    version: number;
    title?: string;
    description?: string;
    contentType?: string;
    bytes?: number;
    uri?: string;
    sourcePath?: string;
    spec?: unknown;
    publishedAt: number;
    primary?: true;
}
export type DynamicWorkflowRunArtifactKind = "file" | "markdown" | "chart" | "table" | "metrics" | "board";
export interface DynamicWorkflowRunArtifact {
    id: string;
    kind: DynamicWorkflowRunArtifactKind;
    title?: string;
    description?: string;
    contentType?: string;
    sourcePath?: string;
    spec?: unknown;
    version: number;
    versions: readonly DynamicWorkflowRunArtifactVersion[];
    itemCount: number;
    primary?: true;
}
export interface DynamicWorkflowRunArtifactItem { sequence: number; siteId: string; ordinal: number; item: unknown; }
export interface DynamicWorkflowRunArtifactItemPage { afterSequence?: number; limit: number; }
export interface DynamicWorkflowRunArtifactBytes { bytes: Uint8Array; contentType: string; }
