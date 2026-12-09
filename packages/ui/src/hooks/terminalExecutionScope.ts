import type { ITerminalService } from "@lcode/services";
type TerminalCreateParams = Parameters<ITerminalService["create"]>[0];
export type TerminalExecutionScope = Pick<TerminalCreateParams, "workspacePath" | "workspaceIdentity" | "sessionId" | "remoteSessionId" | "executionBindingId" | "environmentRef">;
export function createScopedTerminal(terminalService: ITerminalService, params: Pick<TerminalCreateParams, "cols" | "rows" | "cwd">, scope?: TerminalExecutionScope): ReturnType<ITerminalService["create"]> {
    return terminalService.create({
        cols: params.cols,
        rows: params.rows,
        ...(params.cwd ? { cwd: params.cwd } : {}),
        ...(scope?.workspacePath ? { workspacePath: scope.workspacePath } : {}),
        ...(scope?.workspaceIdentity ? { workspaceIdentity: scope.workspaceIdentity } : {}),
        ...(scope?.sessionId ? { sessionId: scope.sessionId } : {}),
        ...(scope?.remoteSessionId ? { remoteSessionId: scope.remoteSessionId } : {}),
        ...(scope?.executionBindingId ? { executionBindingId: scope.executionBindingId } : {}),
        ...(scope?.environmentRef ? { environmentRef: scope.environmentRef } : {}),
    });
}
