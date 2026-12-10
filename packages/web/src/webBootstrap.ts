import type { ServerRemoteInfo } from "@lcode/shared";

export interface WebBootstrapResult {
    wsUrl: string;
    initialWorkspaceAbsPath?: string;
    initialWorkspaceIdentity?: string;
    initialWorkspacePurpose?: "conversation" | "project";
    initialTaskId?: string;
    restoreSession?: boolean;
    allowOpenWorkspace?: boolean;
}

export async function resolveWebBootstrap(
    href: string,
    request: typeof fetch = fetch,
    discoveryTimeoutMs = 2000,
): Promise<WebBootstrapResult> {
    const url = new URL(href);
    const origin = `${url.protocol === "https:" ? "wss:" : "ws:"}//${url.host}`;
    const remoteId = url.searchParams.get("remote");
    if (remoteId) {
        return { wsUrl: `${origin}/ws/remote/${remoteId}` };
    }
    const taskId = url.searchParams.get("task")?.trim();
    const fallback = {
        wsUrl: `${origin}/ws`,
        ...(taskId && /^[A-Za-z0-9_-]{1,200}$/u.test(taskId) ? { initialTaskId: taskId } : {}),
    };
    try {
        // Server-info 只提供启动提示，不让慢响应或卡住的响应体阻塞真正的服务连接。
        const response = await request("/api/server-info", {
            cache: "no-store",
            signal: AbortSignal.timeout(discoveryTimeoutMs),
        });
        if (!response.ok) return fallback;
        const serverInfo = await response.json() as Partial<ServerRemoteInfo> | null;
        const workspace = Array.isArray(serverInfo?.workspaces) ? serverInfo.workspaces[0] : undefined;
        if (typeof workspace?.path !== "string" || !workspace.path) return fallback;
        const normalizedPath = workspace.path.replace(/\\/g, "/");
        if (normalizedPath.endsWith("/Contents/Resources/runtime")) return fallback;
        return {
            ...fallback,
            initialWorkspaceAbsPath: workspace.path,
            ...(workspace.workspaceIdentity ? { initialWorkspaceIdentity: workspace.workspaceIdentity } : {}),
            ...(normalizedPath.endsWith("/.lcode/workspace/default")
                ? { initialWorkspacePurpose: "conversation" as const }
                : {}),
        };
    } catch {
        return fallback;
    }
}
