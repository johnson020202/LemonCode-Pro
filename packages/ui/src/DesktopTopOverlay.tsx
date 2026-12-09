import type { IPlatformService, UpdateStatePayload } from "@lcode/shared";
import type { RefObject } from "react";
import { cn } from "@/components/lib/utils.js";
import { ArrowLeftIcon, ArrowRightIcon, MessageCirclePlus, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { UpdateStatusButton } from "@/UpdateStatusButton.js";
import { DesktopTopOverlayActionButton } from "@/DesktopTopOverlayActionButton.js";
import { createWindowsCaptionControlsStyle, WINDOWS_CAPTION_CONTROLS_RIGHT_INSET_VAR } from "@/windowCaptionControls.js";
interface DesktopTopOverlayProps {
    workspaceAbsPath: string;
    isMacDesktop?: boolean;
    isMacFullscreen?: boolean;
    isWindowsDesktop?: boolean;
    isDesktop?: boolean;
    macWindowControlsLeftPaddingPx?: number;
    windowsWindowControlsRightPaddingPx?: number;
    isSidebarVisible: boolean;
    updateReadyVersion: string | null;
    updateState: UpdateStatePayload | null;
    toggleSidebarShortcutLabel: string;
    newTaskShortcutLabel: string;
    goBackShortcutLabel: string;
    goForwardShortcutLabel: string;
    canTaskNavBack: boolean;
    canTaskNavForward: boolean;
    canGoBack: boolean;
    canGoForward: boolean;
    showNewTaskButton?: boolean;
    platform: IPlatformService;
    onToggleSidebar: () => void;
    onCreateTask: () => void;
    onGoBack: () => void;
    onGoForward: () => void;
    hideTaskNavigationButtons?: boolean;
    newTaskDisabledReason?: string;
    sidebarTriggerRef?: RefObject<HTMLButtonElement | null>;
    sidebarControlsId?: string;
    inert?: boolean;
}
export function DesktopTopOverlay({ workspaceAbsPath: _workspaceAbsPath, isMacDesktop, isMacFullscreen, isWindowsDesktop, isDesktop, macWindowControlsLeftPaddingPx, windowsWindowControlsRightPaddingPx, isSidebarVisible, updateReadyVersion, updateState, toggleSidebarShortcutLabel, newTaskShortcutLabel, goBackShortcutLabel, goForwardShortcutLabel, canTaskNavBack, canTaskNavForward, canGoBack: _canGoBack, canGoForward: _canGoForward, showNewTaskButton, platform, onToggleSidebar, onCreateTask, onGoBack, onGoForward, hideTaskNavigationButtons = false, newTaskDisabledReason, sidebarTriggerRef, sidebarControlsId, inert, }: DesktopTopOverlayProps) {
    const { intl } = useLCodeIntl();
    const SidebarToggleIcon = isSidebarVisible ? PanelLeftClose : PanelLeftOpen;
    const isNativeDesktop = Boolean(isDesktop || isMacDesktop || isWindowsDesktop);
    const isLinuxDesktop = Boolean(isDesktop && !isMacDesktop && !isWindowsDesktop);
    const usesCustomCaptionArea = isWindowsDesktop || isLinuxDesktop;
    const toggleSidebarTitle = intl.formatMessage({ id: "workspaceSidebar.toggleSidebar", });
    const newTaskTitle = intl.formatMessage({ id: "sidebar.newTask" });
    const taskBackTitle = intl.formatMessage({ id: "taskNav.back" });
    const taskForwardTitle = intl.formatMessage({ id: "taskNav.forward" });
    const isNewTaskButtonVisible = showNewTaskButton ?? !isSidebarVisible;
    const macTopOverlayPaddingStyle = isMacDesktop && !isMacFullscreen && Number.isFinite(macWindowControlsLeftPaddingPx)
        ? { paddingLeft: `${Math.round(macWindowControlsLeftPaddingPx ?? 96)}px` }
        : undefined;
    const windowsTopOverlayPaddingStyle = isWindowsDesktop
        ? {
            ...createWindowsCaptionControlsStyle(windowsWindowControlsRightPaddingPx),
            paddingRight: WINDOWS_CAPTION_CONTROLS_RIGHT_INSET_VAR,
        }
        : undefined;
    const topOverlayWidthStyle = isSidebarVisible
        ? { width: "var(--workspace-sidebar-panel-width)" }
        : undefined;
    return (<div style={isNativeDesktop ? topOverlayWidthStyle : undefined} inert={inert ? true : undefined} className={cn("@container/topoverlayer pointer-events-none flex left-0 top-0 z-20 w-fit", isNativeDesktop ? "absolute h-14" : "relative h-12 shrink-0 px-2", usesCustomCaptionArea && "top-1 mt-px")}>
      <div style={{ ...macTopOverlayPaddingStyle, ...windowsTopOverlayPaddingStyle, }} className={cn("flex items-center", isMacDesktop && "h-14", usesCustomCaptionArea && "h-12", usesCustomCaptionArea && "pl-3 ml-px", isMacDesktop &&
            (isMacFullscreen ? (!isSidebarVisible ? "pl-5 pt-1" : "pl-3 pt-1") : "pt-1"))}>
        <div className={cn("pointer-events-auto flex items-center gap-1 shrink-0 [app-region:no-drag]")}>
          {(usesCustomCaptionArea || !isNativeDesktop) && (<DesktopTopOverlayActionButton title={toggleSidebarTitle} shortcut={toggleSidebarShortcutLabel} ariaLabel={toggleSidebarTitle} buttonRef={sidebarTriggerRef} ariaExpanded={isSidebarVisible} ariaControls={sidebarControlsId} onClick={onToggleSidebar}>
              
              <SidebarToggleIcon className="size-4"/>
            </DesktopTopOverlayActionButton>)}
          {isMacDesktop && (<DesktopTopOverlayActionButton title={toggleSidebarTitle} shortcut={toggleSidebarShortcutLabel} ariaLabel={toggleSidebarTitle} buttonRef={sidebarTriggerRef} ariaExpanded={isSidebarVisible} ariaControls={sidebarControlsId} onClick={onToggleSidebar}>
              <SidebarToggleIcon className="size-4"/>
            </DesktopTopOverlayActionButton>)}
          
          {hideTaskNavigationButtons ? null : (<>
              <DesktopTopOverlayActionButton title={taskBackTitle} shortcut={goBackShortcutLabel} ariaLabel={taskBackTitle} testId="desktop-top-nav-back" disabled={!canTaskNavBack} onClick={onGoBack}>
                <ArrowLeftIcon className="size-4"/>
              </DesktopTopOverlayActionButton>
              <DesktopTopOverlayActionButton title={taskForwardTitle} shortcut={goForwardShortcutLabel} ariaLabel={taskForwardTitle} disabled={!canTaskNavForward} onClick={onGoForward}>
                <ArrowRightIcon className="size-4"/>
              </DesktopTopOverlayActionButton>
            </>)}
          <div aria-hidden={!isNewTaskButtonVisible} inert={!isNewTaskButtonVisible ? true : undefined} className={cn("inline-flex overflow-hidden transition-[opacity,width] duration-300 ease-out", isNewTaskButtonVisible ? "w-7 opacity-100" : "pointer-events-none w-0 opacity-0")}>
            <DesktopTopOverlayActionButton title={newTaskDisabledReason ?? newTaskTitle} shortcut={newTaskShortcutLabel} ariaLabel={newTaskTitle} disabled={Boolean(newTaskDisabledReason)} onClick={onCreateTask}>
              <MessageCirclePlus className="size-4"/>
            </DesktopTopOverlayActionButton>
          </div>
          
          
          <UpdateStatusButton platform={platform} version={updateReadyVersion} updateState={updateState} isMacDesktop={isMacDesktop} isWindowsDesktop={isWindowsDesktop}/>
          
        </div>
      </div>
    </div>);
}
