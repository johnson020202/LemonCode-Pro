import { posix } from "node:path";
export interface RemoteCdnBaseOptions { remoteCdnBaseUrl?: string; remoteCdnBaseUrls?: string[]; }
export function resolveRemoteCdnBaseUrls(options: RemoteCdnBaseOptions): string[] {
    const candidates = [...(options.remoteCdnBaseUrls ?? []), options.remoteCdnBaseUrl ?? ""]
        .map((value) => value.trim())
        .filter((value) => value.length > 0);
    return Array.from(new Set(candidates));
}
export function buildReleaseBaseCandidates(remoteCdnBaseUrls: string[], version: string): string[] {
    const candidates = remoteCdnBaseUrls.flatMap((remoteCdnBaseUrl) => {
        const normalizedBase = remoteCdnBaseUrl.replace(/\/+$/, "");
        if (normalizedBase.endsWith(`/${version}`)) {
            return [normalizedBase];
        }
        return [`${normalizedBase}/${version}`, normalizedBase];
    });
    return Array.from(new Set(candidates));
}
export function buildReleaseAssetUrlCandidates(releaseBaseCandidates: string[], fileCandidates: string[]): string[] {
    const urls: string[] = [];
    for (const fileCandidate of fileCandidates) {
        const normalizedFileCandidate = normalizeRemoteAssetRelativePath(fileCandidate, "release asset path");
        for (const releaseBaseCandidate of releaseBaseCandidates) {
            urls.push(joinCdnUrl(releaseBaseCandidate, normalizedFileCandidate));
        }
    }
    return Array.from(new Set(urls));
}
export function buildArtifactUrlCandidates(remoteCdnBaseUrls: string[], artifactPath: string): string[] {
    const normalizedArtifactPath = normalizeRemoteAssetRelativePath(artifactPath, "artifactPath");
    const urls = remoteCdnBaseUrls.map((remoteCdnBaseUrl) => joinCdnUrl(remoteCdnBaseUrl, normalizedArtifactPath));
    return Array.from(new Set(urls));
}
export function buildComponentArtifactUrlCandidates(releaseBaseCandidates: string[], artifactPath: string, version: string): string[] {
    return buildArtifactUrlCandidates(buildComponentReleaseBaseCandidates(releaseBaseCandidates, version), artifactPath);
}
export function buildComponentReleaseBaseCandidates(releaseBaseCandidates: string[], version: string): string[] {
    const candidates = releaseBaseCandidates.flatMap((releaseBaseCandidate) => {
        const normalizedBase = releaseBaseCandidate.replace(/\/+$/, "");
        if (normalizedBase.endsWith(`/${version}`)) {
            return [normalizedBase.slice(0, -version.length - 1), normalizedBase];
        }
        return [normalizedBase];
    });
    return Array.from(new Set(candidates.filter((candidate) => candidate.length > 0)));
}
export function normalizeRemoteAssetRelativePath(rawPath: string, label: string): string {
    const trimmed = rawPath.trim();
    if (!trimmed) {
        throw new Error(`[remote-assets] ${label} is empty`);
    }
    if (trimmed.includes("\\")) {
        throw new Error(`[remote-assets] ${label} must not contain backslash: ${rawPath}`);
    }
    if (trimmed.startsWith("/") || /^[A-Za-z]:/u.test(trimmed)) {
        throw new Error(`[remote-assets] ${label} must be relative path: ${rawPath}`);
    }
    const rawSegments = trimmed.split("/");
    if (rawSegments.some((segment) => segment.length === 0)) {
        throw new Error(`[remote-assets] ${label} contains empty path segment: ${rawPath}`);
    }
    if (rawSegments.includes("..")) {
        throw new Error(`[remote-assets] ${label} must not contain '..': ${rawPath}`);
    }
    if (rawSegments.includes(".")) {
        throw new Error(`[remote-assets] ${label} must not contain '.': ${rawPath}`);
    }
    const normalized = posix.normalize(trimmed);
    const normalizedSegments = normalized.split("/");
    if (normalizedSegments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
        throw new Error(`[remote-assets] ${label} is invalid after normalize: ${rawPath}`);
    }
    return normalizedSegments.join("/");
}
export function assertRemoteCdnBaseVersionMatches(remoteCdnBaseUrls: string[], expectedVersion: string): void {
    const mismatchedBases = remoteCdnBaseUrls.flatMap((remoteCdnBaseUrl) => {
        const pinnedVersion = extractPinnedReleaseVersionFromCdnBaseUrl(remoteCdnBaseUrl);
        if (!pinnedVersion || pinnedVersion === expectedVersion) {
            return [];
        }
        return [{ remoteCdnBaseUrl, pinnedVersion }];
    });
    if (mismatchedBases.length === 0) {
        return;
    }
    throw new Error(`[remote-assets] remoteCdnBaseUrl 版本不匹配：当前应用版本是 ${expectedVersion}，但以下基址固定在其他版本：` +
        `${mismatchedBases.map(({ remoteCdnBaseUrl, pinnedVersion }) => `${pinnedVersion} (${remoteCdnBaseUrl})`).join(", ")}。` +
        `请将 LCODE_REMOTE_ASSET_CDN_BASE_URL 改为不带版本的发布根目录，或改为 ${expectedVersion} 对应目录。`);
}
function joinCdnUrl(baseUrl: string, relativePath: string): string {
    const normalizedBase = baseUrl.replace(/\/+$/, "");
    const encodedRelativePath = encodeRelativePathForUrl(relativePath);
    return `${normalizedBase}/${encodedRelativePath}`;
}
function encodeRelativePathForUrl(relativePath: string): string {
    return relativePath
        .split("/")
        .map((segment) => encodePathSegment(segment))
        .join("/");
}
function encodePathSegment(segment: string): string {
    try {
        return encodeURIComponent(decodeURIComponent(segment));
    }
    catch {
        return encodeURIComponent(segment);
    }
}
function extractPinnedReleaseVersionFromCdnBaseUrl(remoteCdnBaseUrl: string): string | null {
    const normalizedBase = remoteCdnBaseUrl.replace(/\/+$/, "");
    const parsedPathname = tryParseUrlPathname(normalizedBase);
    const pathname = parsedPathname ?? normalizedBase;
    const segments = pathname.split("/").filter((segment) => segment.length > 0);
    const lastSegment = segments.at(-1);
    if (!lastSegment) {
        return null;
    }
    return isSemverLike(lastSegment) ? lastSegment : null;
}
function tryParseUrlPathname(urlOrPath: string): string | null {
    try {
        return new URL(urlOrPath).pathname;
    }
    catch {
        return null;
    }
}
function isSemverLike(value: string): boolean {
    return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u.test(value);
}
