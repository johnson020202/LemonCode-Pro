import { WorkspaceEditorButtonGroup } from "@/WorkspaceEditorButtonGroup.js";
import { WorkspaceSidePaneToggleButton } from "@/WorkspaceSidePaneToggleButton.js";
import { WorkspaceSplitPaneButton } from "@/WorkspaceSplitPaneButton.js";
import { WorkspaceTerminalToggleButton } from "@/WorkspaceTerminalToggleButton.js";
import { cn } from "@/components/lib/utils.js";
import type { WorkspaceHeaderActionSectionProps } from "@/WorkspaceHeaderSections/shared.js";
import { WorkspaceHelpMenuButton } from "@/WorkspaceHelpMenuButton.js";
import { ConversationShareMenu } from "@/ConversationShareMenu.js";
import { DesktopWindowControls } from "@/DesktopWindowControls.js";
export type { WorkspaceHeaderActionSectionProps } from "@/WorkspaceHeaderSections/shared.js";
export function WorkspaceHeaderActionSection({ variant = "task", activeTaskId, user, readOnlyReason, workspaceAbsPath, workspaceIdentity, remoteSessionId, remoteTarget, isDesktop, isTerminalOpen, isSidePaneOpen, isNarrowWebLayout = false, onToggleTerminal, onToggleSidePane, sidePaneTriggerRef, sidePaneControlsId, toggleSidePaneShortcutLabel, onSelectedEditorChange, showWindowControls = false, useWindowsCaptionSpacing = false, }: WorkspaceHeaderActionSectionProps) {
    return (<div className={cn("flex shrink-0 items-center [app-region:no-drag]", useWindowsCaptionSpacing ? "-my-2 h-12 gap-0" : "gap-0.5")}>
      {variant === "task" ? (<WorkspaceEditorButtonGroup disabledReason={readOnlyReason} workspaceAbsPath={workspaceAbsPath} workspaceIdentity={workspaceIdentity} remoteTarget={remoteTarget} onSelectedEditorChange={onSelectedEditorChange}/>) : null}
      
      {activeTaskId && user && isDesktop !== false ? (<ConversationShareMenu taskId={activeTaskId} useWindowsCaptionSpacing={useWindowsCaptionSpacing}/>) : null}
      <WorkspaceSplitPaneButton workspaceAbsPath={workspaceAbsPath} workspaceIdentity={workspaceIdentity} remoteSessionId={remoteSessionId} disabledReason={readOnlyReason} useWindowsCaptionSpacing={useWindowsCaptionSpacing}/>
      <WorkspaceHelpMenuButton isDesktop={Boolean(isDesktop)}/>
      <WorkspaceTerminalToggleButton isTerminalOpen={isTerminalOpen} onToggleTerminal={onToggleTerminal} disabledReason={readOnlyReason} useWindowsCaptionSpacing={useWindowsCaptionSpacing}/>
      
      {!isSidePaneOpen || isNarrowWebLayout ? (<WorkspaceSidePaneToggleButton isSidePaneOpen={isSidePaneOpen} onToggleSidePane={onToggleSidePane} buttonRef={sidePaneTriggerRef} ariaControls={sidePaneControlsId} shortcutLabel={toggleSidePaneShortcutLabel} useWindowsCaptionSpacing={useWindowsCaptionSpacing}/>) : null}
      {showWindowControls && !isSidePaneOpen ? <DesktopWindowControls /> : null}
    </div>);
}
