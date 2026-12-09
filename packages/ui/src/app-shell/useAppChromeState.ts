import { useEffect, useRef, useState } from "react";
import type { DesktopWindowChromeState, IPlatformService, UpdateStatePayload } from "@lcode/shared";
import { logger } from "@/logger.js";
import { toast } from "@/components/ui/toast.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
const MACOS_WINDOW_CONTROLS_DEFAULT_LEFT_PADDING_PX = 96;
const WINDOWS_WINDOW_CONTROLS_DEFAULT_RIGHT_PADDING_PX = 136;
function readFinitePositivePx(value: unknown) {
    return typeof value === "number" && Number.isFinite(value) && value > 0
        ? Math.round(value)
        : null;
}
function resolveInitialWindowControlsPaddingPx({ isDesktop, isMacDesktop, isWindowsDesktop, platform, }: { isDesktop?: boolean; isMacDesktop?: boolean; isWindowsDesktop?: boolean; platform: IPlatformService; }) {
    const metrics = platform.getWindowControlsOverlayMetrics?.();
    const leftPaddingPx = isDesktop && isMacDesktop
        ? (readFinitePositivePx(metrics?.leftPaddingPx) ??
            MACOS_WINDOW_CONTROLS_DEFAULT_LEFT_PADDING_PX)
        : MACOS_WINDOW_CONTROLS_DEFAULT_LEFT_PADDING_PX;
    const rightPaddingPx = isDesktop && isWindowsDesktop
        ? (readFinitePositivePx(metrics?.rightPaddingPx) ??
            WINDOWS_WINDOW_CONTROLS_DEFAULT_RIGHT_PADDING_PX)
        : WINDOWS_WINDOW_CONTROLS_DEFAULT_RIGHT_PADDING_PX;
    return { leftPaddingPx, rightPaddingPx };
}
function resolveLegacyReadyVersionFromState(payload: UpdateStatePayload) {
    return payload.kind === "update-downloaded" ? payload.version : null;
}
export function useAppChromeState({ isDesktop, isMacDesktop, isWindowsDesktop, platform, workspaceAbsPath, }: { isDesktop?: boolean; isMacDesktop?: boolean; isWindowsDesktop?: boolean; platform: IPlatformService; workspaceAbsPath: string; }) {
    const initialWindowControlsPadding = resolveInitialWindowControlsPaddingPx({ isDesktop, isMacDesktop, isWindowsDesktop, platform, });
    const [isMacFullscreen, setIsMacFullscreen] = useState(false);
    const [desktopWindowChromeState, setDesktopWindowChromeState] = useState<DesktopWindowChromeState | null>(null);
    const [macWindowControlsLeftPaddingPx, setMacWindowControlsLeftPaddingPx] = useState(() => initialWindowControlsPadding.leftPaddingPx);
    const [windowsWindowControlsRightPaddingPx, setWindowsWindowControlsRightPaddingPx] = useState(() => initialWindowControlsPadding.rightPaddingPx);
    const [updateReadyVersion, setUpdateReadyVersion] = useState<string | null>(null);
    const [updateState, setUpdateState] = useState<UpdateStatePayload | null>(null);
    const sidebarContainerRef = useRef<HTMLElement | null>(null);
    const hasShownUpdateToastRef = useRef(false);
    const updateStateEventRevisionRef = useRef(0);
    const { intl } = useLCodeIntl();
    useEffect(() => {
        if (!isDesktop || !isMacDesktop) {
            setIsMacFullscreen(false);
            setMacWindowControlsLeftPaddingPx(MACOS_WINDOW_CONTROLS_DEFAULT_LEFT_PADDING_PX);
            return;
        }
        return platform.onWindowFullscreenChanged((fullscreen) => {
            setIsMacFullscreen(fullscreen);
        });
    }, [isDesktop, isMacDesktop, platform]);
    useEffect(() => {
        if (!isDesktop || !platform.getDesktopWindowChromeState) {
            setDesktopWindowChromeState(null);
            return;
        }
        let disposed = false;
        let eventRevision = 0;
        const dispose = platform.onDesktopWindowChromeStateChanged?.((state) => {
            eventRevision += 1;
            setDesktopWindowChromeState(state);
        });
        const requestRevision = eventRevision;
        void platform.getDesktopWindowChromeState().then((state) => {
            if (!disposed && eventRevision === requestRevision)
                setDesktopWindowChromeState(state);
        }, (error) => logger.warn("[app-chrome] \u540C\u6B65\u684C\u9762\u7A97\u53E3\u5916\u89C2\u72B6\u6001\u5931\u8D25", { error }));
        return () => {
            disposed = true;
            dispose?.();
        };
    }, [isDesktop, platform]);
    useEffect(() => {
        const isLinuxDesktop = isDesktop && !isMacDesktop && !isWindowsDesktop;
        const rootElement = document.documentElement;
        if (!rootElement)
            return;
        rootElement.classList.toggle("window-maximized", isLinuxDesktop && (desktopWindowChromeState?.isMaximized ?? false));
        return () => rootElement.classList.remove("window-maximized");
    }, [desktopWindowChromeState?.isMaximized, isDesktop, isMacDesktop, isWindowsDesktop]);
    useEffect(() => {
        if (!isDesktop ||
            (!isMacDesktop && !isWindowsDesktop) ||
            !platform.onWindowControlsOverlayChanged) {
            setMacWindowControlsLeftPaddingPx(MACOS_WINDOW_CONTROLS_DEFAULT_LEFT_PADDING_PX);
            setWindowsWindowControlsRightPaddingPx(WINDOWS_WINDOW_CONTROLS_DEFAULT_RIGHT_PADDING_PX);
            return;
        }
        return platform.onWindowControlsOverlayChanged((metrics) => {
            const leftPaddingPx = readFinitePositivePx(metrics.leftPaddingPx);
            const rightPaddingPx = readFinitePositivePx(metrics.rightPaddingPx);
            logger.debug("[app-chrome] \u6536\u5230\u539F\u751F\u7A97\u53E3\u63A7\u5236\u533A\u51E0\u4F55\u53D8\u5316", { isMacDesktop, isWindowsDesktop, leftPaddingPx, rightPaddingPx, });
            if (isMacDesktop && leftPaddingPx !== null) {
                setMacWindowControlsLeftPaddingPx(leftPaddingPx);
            }
            if (isWindowsDesktop && rightPaddingPx !== null) {
                setWindowsWindowControlsRightPaddingPx(rightPaddingPx);
            }
        });
    }, [isDesktop, isMacDesktop, isWindowsDesktop, platform]);
    useEffect(() => {
        if (!platform.onUpdateReady) {
            return;
        }
        return platform.onUpdateReady((version) => {
            logger.info("[App] \u6536\u5230\u53EF\u5B89\u88C5\u66F4\u65B0", { workspaceAbsPath, version, });
            setUpdateReadyVersion(version);
            if (isWindowsDesktop && !hasShownUpdateToastRef.current) {
                hasShownUpdateToastRef.current = true;
                toast(intl.formatMessage({ id: "update.toast.ready" }, { version }), { durationMs: 4000, position: "bottom-left", variant: "update", });
            }
        });
    }, [platform, workspaceAbsPath, isWindowsDesktop, intl]);
    useEffect(() => {
        let cancelled = false;
        if (platform.getUpdateState) {
            const requestRevision = updateStateEventRevisionRef.current;
            void platform.getUpdateState().then((payload) => {
                if (!cancelled && updateStateEventRevisionRef.current === requestRevision) {
                    setUpdateState(payload);
                    setUpdateReadyVersion(resolveLegacyReadyVersionFromState(payload));
                }
            }, (error) => {
                logger.warn("[App] \u540C\u6B65\u81EA\u52A8\u66F4\u65B0\u72B6\u6001\u5931\u8D25", { error });
            });
        }
        if (!platform.onUpdateStateChanged) {
            return () => {
                cancelled = true;
            };
        }
        const dispose = platform.onUpdateStateChanged((payload) => {
            updateStateEventRevisionRef.current += 1;
            setUpdateState(payload);
            setUpdateReadyVersion(resolveLegacyReadyVersionFromState(payload));
        });
        return () => {
            cancelled = true;
            dispose();
        };
    }, [platform]);
    return {
        isMacFullscreen,
        desktopWindowChromeState,
        macWindowControlsLeftPaddingPx,
        windowsWindowControlsRightPaddingPx,
        updateReadyVersion,
        updateState,
        sidebarContainerRef,
    };
}
