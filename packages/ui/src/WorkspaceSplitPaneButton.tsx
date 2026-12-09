import { Columns2Icon } from "lucide-react";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { WINDOWS_CAPTION_CONTROL_CLASS } from "@/windowCaptionControls.js";
import { runUserAction } from "@/lib/userActionTelemetry.js";
import { countPanes, effectiveFocusedPaneId, MAX_WORKBENCH_PANES, usePaneLayoutStore, type PaneWorkspaceScope } from "@/v4/paneLayoutStore.js";
import { useWorkbenchGroupStore } from "@/v4/workbenchGroupStore.js";
export function WorkspaceSplitPaneButton({ workspaceAbsPath, workspaceIdentity, remoteSessionId, disabledReason, useWindowsCaptionSpacing = false, }: {
    workspaceAbsPath: string;
    workspaceIdentity?: string;
    remoteSessionId?: string;
    disabledReason?: string;
    useWindowsCaptionSpacing?: boolean;
}) {
    const activeGroup = useWorkbenchGroupStore((state) => state.activeGroupId ? (state.groups[state.activeGroupId] ?? null) : null);
    const layoutPaneCount = usePaneLayoutStore((state) => countPanes(state));
    const paneCount = activeGroup ? countPanes(activeGroup) : layoutPaneCount;
    const canSplit = paneCount < MAX_WORKBENCH_PANES;
    const isMultiPane = paneCount > 1;
    const handleAddParallelDialog = () => {
        const scope: PaneWorkspaceScope = {
            workspacePath: workspaceAbsPath,
            ...(workspaceIdentity ? { workspaceIdentity } : {}),
            ...(remoteSessionId ? { remoteSessionId } : {}),
        };
        const groupState = useWorkbenchGroupStore.getState();
        const group = groupState.activeGroupId ? (groupState.groups[groupState.activeGroupId] ?? null) : null;
        if (group) {
            groupState.splitDraftPane(group.id, group.focusedPaneId, "row", scope);
            return;
        }
        const layout = usePaneLayoutStore.getState();
        layout.splitPane(effectiveFocusedPaneId(layout), "row", scope);
    };
    const label = canSplit
        ? `并行多任务分屏（${paneCount}/${MAX_WORKBENCH_PANES}，支持同模型/不同模型并发）`
        : `已达最大 ${MAX_WORKBENCH_PANES} 窗格并行上限`;
    return (<ControlHintTooltip title={disabledReason ?? label} side="bottom">
      <Button type="button" variant="ghost" size="icon-md" data-testid="workspace-split-pane-button" className={cn("relative text-foreground hover:bg-hover hover:text-foreground [app-region:no-drag]", useWindowsCaptionSpacing && WINDOWS_CAPTION_CONTROL_CLASS, isMultiPane && "!bg-selected text-foreground")} aria-label={label} disabled={Boolean(disabledReason) || !canSplit} onClick={() => runUserAction({
            input: { featureId: "task.layout", action: "split_right", trigger: "button" },
            operation: handleAddParallelDialog,
            completed: { resultSource: "local_commit" },
            failureStage: "pane_split",
        })}>
        <Columns2Icon className="size-4"/>
        {isMultiPane ? (<span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--color-brand)] px-0.5 text-[9px] font-semibold leading-none text-white">
            {paneCount}
          </span>) : null}
      </Button>
    </ControlHintTooltip>);
}
