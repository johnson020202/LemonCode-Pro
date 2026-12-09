import { useEffect, useRef, useState } from "react";
import type { BrowserViewScreenshotSurfacePreparePayload, BrowserViewScreenshotSurfaceReleasePayload } from "@lcode/shared";
import { usePlatform } from "@/hooks/usePlatform.js";
import type { BrowserUseSidePaneTab, WorkspaceSidePaneTab } from "@/lib/workspaceSidePane.js";
import { logger } from "@/logger.js";
function matchesTab(tab: BrowserUseSidePaneTab, payload: BrowserViewScreenshotSurfacePreparePayload): boolean {
    return (tab.workspaceKey === payload.workspaceKey &&
        tab.sessionId === payload.sessionId &&
        tab.browserId === payload.browserId &&
        tab.browserGeneration === payload.browserGeneration &&
        tab.tabId === payload.tabId);
}
function matchesTabLoose(tab: BrowserUseSidePaneTab, payload: BrowserViewScreenshotSurfacePreparePayload): boolean {
    return (tab.workspaceKey === payload.workspaceKey &&
        tab.sessionId === payload.sessionId &&
        tab.tabId === payload.tabId);
}
function matchesRequest(request: BrowserViewScreenshotSurfacePreparePayload, payload: BrowserViewScreenshotSurfaceReleasePayload): boolean {
    return (request.requestId === payload.requestId &&
        request.workspaceKey === payload.workspaceKey &&
        request.sessionId === payload.sessionId &&
        request.tabId === payload.tabId &&
        request.webContentsId === payload.webContentsId);
}
function findScreenshotSurfaceTab(tabs: readonly WorkspaceSidePaneTab[], payload: BrowserViewScreenshotSurfacePreparePayload): BrowserUseSidePaneTab | undefined {
    return tabs.find((tab): tab is BrowserUseSidePaneTab => tab.type === "browser-use" && matchesTab(tab, payload));
}
export function findScreenshotSurfaceTabForRender(tabs: readonly WorkspaceSidePaneTab[], payload: BrowserViewScreenshotSurfacePreparePayload): BrowserUseSidePaneTab | undefined {
    return (findScreenshotSurfaceTab(tabs, payload) ??
        tabs.find((tab): tab is BrowserUseSidePaneTab => tab.type === "browser-use" && matchesTabLoose(tab, payload)));
}
function findScreenshotSurfaceTabForPrepare(tabs: readonly WorkspaceSidePaneTab[], payload: BrowserViewScreenshotSurfacePreparePayload): BrowserUseSidePaneTab | undefined {
    return findScreenshotSurfaceTabForRender(tabs, payload);
}
export function useBrowserScreenshotSurfaceRequest(tabs: readonly WorkspaceSidePaneTab[]): BrowserViewScreenshotSurfacePreparePayload | null {
    const platform = usePlatform();
    const [request, setRequest] = useState<BrowserViewScreenshotSurfacePreparePayload | null>(null);
    const tabsRef = useRef(tabs);
    tabsRef.current = tabs;
    useEffect(() => {
        const disposePrepare = platform.onBrowserViewScreenshotSurfacePrepare?.((payload) => {
            if (!findScreenshotSurfaceTabForPrepare(tabsRef.current, payload)) {
                logger.debug("[browser-use] \u5FFD\u7565\u975E\u5F53\u524D renderer tab \u7684\u622A\u56FE surface prepare", { requestId: payload.requestId, tabId: payload.tabId, });
                return;
            }
            logger.debug("[browser-use] \u63A5\u6536\u622A\u56FE surface prepare", { requestId: payload.requestId, tabId: payload.tabId, webContentsId: payload.webContentsId, });
            setRequest((current) => {
                if (current && current.requestId !== payload.requestId) {
                    logger.debug("[browser-use] \u4FDD\u7559\u4ECD\u5728\u51C6\u5907\u4E2D\u7684\u622A\u56FE surface \u8BF7\u6C42", { requestId: current.requestId, tabId: current.tabId, });
                    return current;
                }
                return payload;
            });
        });
        const disposeRelease = platform.onBrowserViewScreenshotSurfaceRelease?.((payload) => {
            setRequest((current) => {
                if (!current || !matchesRequest(current, payload)) {
                    return current;
                }
                return null;
            });
        });
        return () => {
            disposePrepare?.();
            disposeRelease?.();
        };
    }, [platform]);
    return request;
}
