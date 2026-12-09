import { useState, useEffect, useCallback, useRef } from "react";
import type { IDisposable } from "@lcode/rpc";
import type { ITerminalService } from "@lcode/services";
import { createScopedTerminal, type TerminalExecutionScope } from "./terminalExecutionScope.js";
export type { TerminalExecutionScope } from "./terminalExecutionScope.js";
import { logger } from "@/logger.js";
import { useServices } from "./useServices.js";
export function useTerminalCreate(terminalService: ITerminalService, scope?: TerminalExecutionScope): (params: Parameters<typeof createScopedTerminal>[1]) => ReturnType<ITerminalService["create"]> {
    const scopeRef = useRef(scope);
    scopeRef.current = scope;
    return useCallback((params: Parameters<typeof createScopedTerminal>[1]) => createScopedTerminal(terminalService, params, scopeRef.current), [terminalService]);
}
export function useTerminal(opts: {
    cols: number;
    rows: number;
    cwd?: string;
    executionScope?: TerminalExecutionScope;
    onData?: (data: string) => void;
    onExit?: (code: number) => void;
}) {
    const { terminalService } = useServices();
    const createTerminal = useTerminalCreate(terminalService, opts.executionScope);
    const [terminalId, setTerminalId] = useState<string | null>(null);
    const disposablesRef = useRef<IDisposable[]>([]);
    const onDataRef = useRef(opts.onData);
    onDataRef.current = opts.onData;
    const onExitRef = useRef(opts.onExit);
    onExitRef.current = opts.onExit;
    useEffect(() => {
        let cancelled = false;
        let id: string | null = null;
        createTerminal({ cols: opts.cols, rows: opts.rows, cwd: opts.cwd })
            .then(({ id: newId }) => {
            if (cancelled) {
                terminalService.dispose({ id: newId });
                return;
            }
            id = newId;
            setTerminalId(newId);
            const dataSub = terminalService.onDynamicData(newId)((data) => {
                onDataRef.current?.(data);
            });
            disposablesRef.current.push(dataSub);
            const exitSub = terminalService.onDynamicExit(newId)((code) => {
                onExitRef.current?.(code);
            });
            disposablesRef.current.push(exitSub);
        })
            .catch((error) => {
            if (cancelled)
                return;
            logger.error("[terminal] failed to create terminal", error);
        });
        return () => {
            cancelled = true;
            for (const d of disposablesRef.current)
                d.dispose();
            disposablesRef.current = [];
            if (id)
                terminalService.dispose({ id });
        };
    }, [createTerminal, terminalService, opts.cols, opts.rows, opts.cwd]);
    const write = useCallback((data: string) => {
        if (terminalId)
            terminalService.write({ id: terminalId, data });
    }, [terminalService, terminalId]);
    const resize = useCallback((cols: number, rows: number) => {
        if (terminalId)
            terminalService.resize({ id: terminalId, cols, rows });
    }, [terminalService, terminalId]);
    return { terminalId, write, resize };
}
