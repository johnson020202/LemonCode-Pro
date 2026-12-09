import type { WorkspaceFileEntry } from "@lcode/shared";
export const WORKSPACE_FILE_SEARCH_DISPLAY_CAP = 1000;
export interface WorkspaceFileSearchCandidate {
    id: string;
    name: string;
    path: string;
    relativePath: string;
    type: WorkspaceFileEntry["type"];
    lowercaseName: string;
    lowercaseRelativePath: string;
    lowercasePath: string;
}
export interface FilterWorkspaceFileSearchCandidatesOptions { limit?: number; requireQuery?: boolean; }
export function hasWorkspaceFileSearchQuery(query: string): boolean {
    return query.trim().length > 0;
}
export function mapWorkspaceFileEntriesToSearchCandidates(entries: WorkspaceFileEntry[]): WorkspaceFileSearchCandidate[] {
    return entries.map((entry) => {
        const lowercaseRelativePath = entry.relativePath.trim().toLowerCase();
        return {
            id: entry.relativePath,
            name: entry.name,
            path: entry.path,
            relativePath: entry.relativePath,
            type: entry.type,
            lowercaseName: entry.name.trim().toLowerCase(),
            lowercaseRelativePath,
            lowercasePath: entry.path.trim().toLowerCase(),
        };
    });
}
export function scoreWorkspaceFileFuzzyMatch(text: string, query: string): number | null {
    const normalizedText = text.trim().toLowerCase();
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedText) {
        return null;
    }
    if (!normalizedQuery) {
        return 0;
    }
    if (normalizedText.startsWith(normalizedQuery)) {
        return normalizedText.length - normalizedQuery.length;
    }
    const substringIndex = normalizedText.indexOf(normalizedQuery);
    if (substringIndex !== -1) {
        return 100 + substringIndex;
    }
    let score = 200;
    let searchStart = 0;
    for (const char of normalizedQuery) {
        const foundIndex = normalizedText.indexOf(char, searchStart);
        if (foundIndex === -1) {
            return null;
        }
        score += foundIndex - searchStart;
        searchStart = foundIndex + 1;
    }
    return score + (normalizedText.length - normalizedQuery.length);
}
function scoreNormalizedFuzzyMatch(normalizedText: string, normalizedQuery: string): number | null {
    if (!normalizedText) {
        return null;
    }
    if (normalizedText.startsWith(normalizedQuery)) {
        return normalizedText.length - normalizedQuery.length;
    }
    const substringIndex = normalizedText.indexOf(normalizedQuery);
    if (substringIndex !== -1) {
        return 100 + substringIndex;
    }
    let score = 200;
    let searchStart = 0;
    for (const char of normalizedQuery) {
        const foundIndex = normalizedText.indexOf(char, searchStart);
        if (foundIndex === -1) {
            return null;
        }
        score += foundIndex - searchStart;
        searchStart = foundIndex + 1;
    }
    return score + (normalizedText.length - normalizedQuery.length);
}
export function getWorkspaceFileSearchCandidateScore(candidate: WorkspaceFileSearchCandidate, query: string): number | null {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
        return 0;
    }
    const nameScore = scoreNormalizedFuzzyMatch(candidate.lowercaseName, normalizedQuery);
    const relativePathScore = scoreNormalizedFuzzyMatch(candidate.lowercaseRelativePath, normalizedQuery);
    const pathScore = scoreNormalizedFuzzyMatch(candidate.lowercasePath, normalizedQuery);
    const keywordScore = Math.min(relativePathScore !== null ? relativePathScore + 300 : Number.POSITIVE_INFINITY, pathScore !== null ? pathScore + 300 : Number.POSITIVE_INFINITY);
    const bestScore = Math.min(nameScore ?? Number.POSITIVE_INFINITY, relativePathScore !== null ? relativePathScore + 25 : Number.POSITIVE_INFINITY, keywordScore);
    return Number.isFinite(bestScore) ? bestScore : null;
}
function applyWorkspaceFileSearchLimit<T>(items: T[], limit?: number): T[] {
    if (!Number.isFinite(limit)) {
        return items;
    }
    const safeLimit = Math.max(0, Math.trunc(limit ?? 0));
    return items.slice(0, safeLimit);
}
function getDefaultWorkspaceFileSearchPriority(candidate: WorkspaceFileSearchCandidate): number {
    return candidate.type === "directory" ? 1 : 0;
}
function sortDefaultWorkspaceFileSearchCandidates(candidates: WorkspaceFileSearchCandidate[]): WorkspaceFileSearchCandidate[] {
    return candidates
        .map((candidate, index) => ({ candidate, index, priority: getDefaultWorkspaceFileSearchPriority(candidate), }))
        .sort((left, right) => left.priority - right.priority || left.index - right.index)
        .map(({ candidate }) => candidate);
}
interface ScoredWorkspaceFileSearchCandidate { candidate: WorkspaceFileSearchCandidate; index: number; score: number; }
function compareScoredWorkspaceFileSearchCandidates(left: ScoredWorkspaceFileSearchCandidate, right: ScoredWorkspaceFileSearchCandidate): number {
    if (left.score !== right.score) {
        return left.score - right.score;
    }
    if (left.index !== right.index) {
        return left.index - right.index;
    }
    return left.candidate.name.localeCompare(right.candidate.name);
}
function findInsertionIndexByBinarySearch(bestMatches: ScoredWorkspaceFileSearchCandidate[], scored: ScoredWorkspaceFileSearchCandidate): number {
    let low = 0;
    let high = bestMatches.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        const midItem = bestMatches[mid];
        if (midItem !== undefined && compareScoredWorkspaceFileSearchCandidates(scored, midItem) < 0) {
            high = mid;
        }
        else {
            low = mid + 1;
        }
    }
    return low === bestMatches.length ? -1 : low;
}
export function filterWorkspaceFileSearchCandidates(candidates: WorkspaceFileSearchCandidate[], query: string, options: FilterWorkspaceFileSearchCandidatesOptions = {}): WorkspaceFileSearchCandidate[] {
    const effectiveLimit = options.limit ?? WORKSPACE_FILE_SEARCH_DISPLAY_CAP;
    const normalizedQuery = query.trim();
    if (!normalizedQuery) {
        return options.requireQuery
            ? []
            : applyWorkspaceFileSearchLimit(sortDefaultWorkspaceFileSearchCandidates(candidates), effectiveLimit);
    }
    const bestMatches: ScoredWorkspaceFileSearchCandidate[] = [];
    for (const [index, candidate] of candidates.entries()) {
        const score = getWorkspaceFileSearchCandidateScore(candidate, normalizedQuery);
        if (score === null) {
            continue;
        }
        const scored = { candidate, index, score };
        const worst = bestMatches[bestMatches.length - 1];
        if (worst !== undefined &&
            bestMatches.length >= effectiveLimit &&
            compareScoredWorkspaceFileSearchCandidates(scored, worst) >= 0) {
            continue;
        }
        const insertionIndex = findInsertionIndexByBinarySearch(bestMatches, scored);
        if (insertionIndex === -1) {
            if (bestMatches.length < effectiveLimit) {
                bestMatches.push(scored);
            }
            continue;
        }
        bestMatches.splice(insertionIndex, 0, scored);
        if (bestMatches.length > effectiveLimit) {
            bestMatches.pop();
        }
    }
    return bestMatches.map(({ candidate }) => candidate);
}
