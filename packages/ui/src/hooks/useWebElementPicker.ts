import { useCallback, useEffect, useRef, useState } from "react";
import { logger } from "@/logger.js";
import { dispatchWebElementContextAddToChat, isWebElementContextPayload, type WebElementContextPayload } from "@/lib/webElementContext.js";
import { buildCancelWebElementPickerScript, buildWebElementPickerScript, type WebElementPickerScriptLabels, type WebElementPickerScriptResult } from "@/lib/webElementPickerScript.js";
interface UseWebElementPickerOptions {
    executeJs: (script: string) => Promise<unknown>;
    workspacePath: string;
    workspaceIdentity?: string;
    labels?: Partial<WebElementPickerScriptLabels>;
}
function isWebElementPickerScriptResult(result: unknown): result is WebElementPickerScriptResult {
    if (typeof result !== "object" || result === null) {
        return false;
    }
    const candidate = result as WebElementPickerScriptResult;
    return (candidate.status === "cancelled" ||
        (candidate.status === "selected" &&
            typeof candidate.element === "object" &&
            candidate.element !== null));
}
function buildPayload(params: { result: Extract<WebElementPickerScriptResult, { status: "selected"; }>; workspacePath: string; workspaceIdentity?: string; }): WebElementContextPayload | null {
    const payload: WebElementContextPayload = {
        ...params.result.element,
        workspacePath: params.workspacePath,
        ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
    };
    return isWebElementContextPayload(payload) ? payload : null;
}
function sanitizeUrlForLog(url: string) {
    try {
        const parsed = new URL(url);
        return `${parsed.origin}${parsed.pathname}`;
    }
    catch {
        return url.split(/[?#]/u)[0] ?? "";
    }
}
export function useWebElementPicker({ executeJs, workspacePath, workspaceIdentity, labels, }: UseWebElementPickerOptions) {
    const [isPicking, setIsPicking] = useState(false);
    const activePickerRunRef = useRef(0);
    const executeJsRef = useRef(executeJs);
    executeJsRef.current = executeJs;
    const cancelPicking = useCallback(async () => {
        activePickerRunRef.current += 1;
        setIsPicking(false);
        try {
            await executeJsRef.current(buildCancelWebElementPickerScript());
        }
        catch (error) {
            logger.debug("[UnifiedBrowserView] \u53D6\u6D88\u7F51\u9875\u5143\u7D20\u9009\u62E9\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), });
        }
    }, []);
    const startPicking = useCallback(async () => {
        const runId = activePickerRunRef.current + 1;
        activePickerRunRef.current = runId;
        setIsPicking(true);
        logger.info("[UnifiedBrowserView] \u5F00\u59CB\u7F51\u9875\u5143\u7D20\u9009\u62E9");
        try {
            const result = await executeJsRef.current(buildWebElementPickerScript(labels ? { labels } : {}));
            if (activePickerRunRef.current !== runId) {
                return;
            }
            if (!isWebElementPickerScriptResult(result)) {
                logger.warn("[UnifiedBrowserView] \u7F51\u9875\u5143\u7D20\u9009\u62E9\u8FD4\u56DE\u4E86\u65E0\u6CD5\u8BC6\u522B\u7684\u7ED3\u679C");
                return;
            }
            if (result.status === "cancelled") {
                logger.info("[UnifiedBrowserView] \u7F51\u9875\u5143\u7D20\u9009\u62E9\u5DF2\u53D6\u6D88");
                return;
            }
            const payload = buildPayload({ result, workspacePath, workspaceIdentity, });
            if (!payload) {
                logger.warn("[UnifiedBrowserView] \u7F51\u9875\u5143\u7D20\u4E0A\u4E0B\u6587\u65E0\u6548\uFF0C\u5DF2\u4E22\u5F03");
                return;
            }
            dispatchWebElementContextAddToChat(payload);
            logger.info("[UnifiedBrowserView] \u7F51\u9875\u5143\u7D20\u4E0A\u4E0B\u6587\u5DF2\u52A0\u5165\u804A\u5929", { tagName: payload.tagName, url: sanitizeUrlForLog(payload.pageUrl), });
        }
        catch (error) {
            logger.warn("[UnifiedBrowserView] \u7F51\u9875\u5143\u7D20\u9009\u62E9\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), });
            throw error;
        }
        finally {
            if (activePickerRunRef.current === runId) {
                setIsPicking(false);
            }
        }
    }, [labels, workspaceIdentity, workspacePath]);
    const togglePicking = useCallback(async () => {
        if (isPicking) {
            await cancelPicking();
            return;
        }
        await startPicking();
    }, [cancelPicking, isPicking, startPicking]);
    useEffect(() => {
        if (!isPicking) {
            return;
        }
        const handleWindowKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") {
                return;
            }
            event.preventDefault();
            void cancelPicking();
        };
        window.addEventListener("keydown", handleWindowKeyDown, true);
        return () => {
            window.removeEventListener("keydown", handleWindowKeyDown, true);
        };
    }, [cancelPicking, isPicking]);
    useEffect(() => {
        return () => {
            void cancelPicking();
        };
    }, [cancelPicking]);
    return { cancelPicking, isPicking, startPicking, togglePicking, };
}
