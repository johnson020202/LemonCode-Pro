import { useCallback } from "react";
import type { IServiceAccessor } from "@lcode/services";
import { TerminalSession } from "@/terminal/TerminalSession.js";
import type { TerminalExecutionScope } from "@/hooks/useTerminalService.js";
export function SidePaneTerminalPane({ services, sessionId, workspaceKey, cwd, executionScope, isVisible, isWindowsDesktop = false, onOpenBrowserUrl, }: {
    services: IServiceAccessor;
    sessionId: string;
    workspaceKey?: string;
    cwd?: string;
    executionScope?: TerminalExecutionScope;
    isVisible: boolean;
    isWindowsDesktop?: boolean;
    onOpenBrowserUrl: (url: string) => void;
}) {
    const handleShellLabelChange = useCallback(() => {
    }, []);
    return (<section className="h-full min-h-0 overflow-hidden bg-background p-3">
      <TerminalSession sessionId={sessionId} persistentKey={sessionId} workspaceKey={workspaceKey} services={services} cwd={cwd} executionScope={executionScope} isVisible={isVisible} isWindowsDesktop={isWindowsDesktop} onShellLabelChange={handleShellLabelChange} onOpenBrowserUrl={onOpenBrowserUrl}/>
    </section>);
}
