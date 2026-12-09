export const MEMORY_RECALL_TYPES = ["user", "feedback", "project", "reference"] as const;
export type MemoryRecallType = (typeof MEMORY_RECALL_TYPES)[number];
export interface MemoryManifestEntry { description?: string; filePath: string; filename: string; mtimeMs: number; type?: MemoryRecallType; }
export interface IndexedMemoryDocument extends MemoryManifestEntry {
  content: string;
  indexedBytes: number;
  metadataTokens: ReadonlySet<string>;
  sourceHash?: string;
  sourceMtimeMs?: number;
  termFrequencies: ReadonlyMap<string, number>;
  tokenCount: number;
  truncated?: boolean;
  validUntilMs?: number;
}
export interface MemoryMatchExplanation { matchedTerms?: readonly string[]; metadataMatches?: readonly string[]; }
export interface RankedMemoryDocument extends MemoryMatchExplanation { document: IndexedMemoryDocument; score: number; }
export interface MemoryRecallResult extends MemoryManifestEntry, MemoryMatchExplanation { content: string; score: number; sourceHash?: string; }
export interface MemoryCandidateScanStats {
  complete: boolean;
  truncated: boolean;
  rejected: number;
  failedDirectories: number;
  scannedDirectories: number;
  processedEntries: number;
  unknownDirectories: number;
}
export interface MemoryCandidateScanResult { paths: string[]; scan: MemoryCandidateScanStats; }
export interface ProjectMemoryRecallHealth {
  scanLimited: boolean;
  failedFileCount: number;
  expiredCount: number;
  truncatedFileCount: number;
  indexedBytes: number;
}
export interface ProjectMemoryRecallOutcome {
  attachment?: string;
  candidateCount: number;
  indexedCount: number;
  matchCount: number;
  results: readonly MemoryRecallResult[];
  health?: ProjectMemoryRecallHealth;
  scan?: MemoryCandidateScanStats;
}
