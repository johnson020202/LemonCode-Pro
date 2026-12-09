import type { RemoteTarget } from "./remoteTarget.js";
export type RemoteWorkspaceIdentityKind = "ssh" | "wsl" | "docker";
export interface ParsedRemoteWorkspaceIdentity { kind: RemoteWorkspaceIdentityKind; workspacePath: string; }
const REMOTE_IDENTITY_PREFIX = "remote:";
const AUTHORITY_SEGMENTS: Record<RemoteWorkspaceIdentityKind, number> = { ssh: 3, wsl: 1, docker: 1, };
function isRemoteWorkspaceIdentityKind(value: string): value is RemoteWorkspaceIdentityKind {
    return value === "ssh" || value === "wsl" || value === "docker";
}
function normalizeWorkspacePathForIdentity(workspacePath: string): string {
    const normalized = workspacePath.replace(/\\/g, "/").replace(/\/+/g, "/");
    const trimmed = normalized.replace(/^\/+|\/+$/g, "");
    return `/${trimmed}`;
}
export function buildRemoteWorkspaceIdentity(workspacePath: string, target: RemoteTarget): string {
    const normalizedPath = normalizeWorkspacePathForIdentity(workspacePath);
    switch (target.kind) {
        case "ssh":
            return `remote:ssh:${target.host.trim().toLowerCase()}:${target.port ?? 22}:${target.username.trim()}:${normalizedPath}`;
        case "wsl": {
            const distro = target.distro?.trim() || "default";
            const user = target.user?.trim();
            return user
                ? `remote:wsl:${distro}:${user}:${normalizedPath}`
                : `remote:wsl:${distro}:${normalizedPath}`;
        }
        case "docker":
            return `remote:docker:${target.container}:${normalizedPath}`;
    }
}
export function parseRemoteWorkspaceIdentity(identity: string): ParsedRemoteWorkspaceIdentity | null {
    if (!identity.startsWith(REMOTE_IDENTITY_PREFIX)) {
        return null;
    }
    const rest = identity.slice(REMOTE_IDENTITY_PREFIX.length);
    const kindEnd = rest.indexOf(":");
    if (kindEnd <= 0) {
        return null;
    }
    const kind = rest.slice(0, kindEnd);
    if (!isRemoteWorkspaceIdentityKind(kind)) {
        return null;
    }
    let cursor = kindEnd + 1;
    for (let i = 0; i < AUTHORITY_SEGMENTS[kind]; i++) {
        const next = rest.indexOf(":", cursor);
        if (next <= cursor) {
            return null;
        }
        cursor = next + 1;
    }
    if (kind === "wsl" && rest[cursor] !== "/") {
        const userEnd = rest.indexOf(":", cursor);
        if (userEnd <= cursor) {
            return null;
        }
        cursor = userEnd + 1;
    }
    const workspacePath = rest.slice(cursor);
    if (!workspacePath.startsWith("/")) {
        return null;
    }
    return { kind, workspacePath };
}
export function isRemoteWorkspaceIdentity(identity: string): boolean {
    return parseRemoteWorkspaceIdentity(identity) !== null;
}
export function replaceRemoteWorkspaceIdentityPath(identity: string, workspacePath: string): string | null {
    const parsed = parseRemoteWorkspaceIdentity(identity);
    if (!parsed)
        return null;
    return `${identity.slice(0, identity.length - parsed.workspacePath.length)}${normalizeWorkspacePathForIdentity(workspacePath)}`;
}
