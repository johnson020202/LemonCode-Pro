import { memo } from "react";
import { TID_V4_PANE_WORKSPACE_BADGE, TID_V4_SESSION_TITLE, TID_V4_SPLIT_CLOSE, TID_V4_SPLIT_DOWN, TID_V4_SPLIT_OPEN } from "@lcode/shared";
import { Columns2Icon, Rows2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { runUserAction } from "@/lib/userActionTelemetry.js";
export interface PaneWorkspaceBadge { label: string; workspacePath: string; remote: boolean; }
interface ConversationHeaderProps {
    title: string;
    onSplitRight?: () => void;
    onSplitDown?: () => void;
    onClosePane?: () => void;
    workspaceBadge?: PaneWorkspaceBadge;
}
function ConversationHeaderImpl({ title, onSplitRight, onSplitDown, onClosePane, workspaceBadge }: ConversationHeaderProps) {
    const { intl } = useLCodeIntl();
    const hasRightActions = Boolean(onSplitRight) || Boolean(onSplitDown) || Boolean(onClosePane);
    return (<>
      <span data-testid={TID_V4_SESSION_TITLE} data-title={title} className="sr-only"/>
      {workspaceBadge ? (<div data-v4-pane-badge="floating" className="pointer-events-none absolute left-2 top-2 z-20 flex max-w-[calc(100%-6rem)] items-center gap-1">
          <span data-testid={TID_V4_PANE_WORKSPACE_BADGE} data-remote={workspaceBadge.remote ? "true" : "false"} title={workspaceBadge.workspacePath} className="pointer-events-auto flex h-7 max-w-[10rem] shrink items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-popover)]/92 px-2 font-mono text-ui-base text-[var(--color-foreground-subtle)] shadow-sm backdrop-blur-sm">
            <span className="truncate">{workspaceBadge.label}</span>
            {workspaceBadge.remote ? (<span className="shrink-0">{intl.formatMessage({ id: "v4Pane.remote" })}</span>) : null}
          </span>
        </div>) : null}
      {hasRightActions ? (<div data-v4-pane-actions="floating" className="pointer-events-none absolute right-2 top-2 z-20 flex items-center gap-1">
          {onSplitRight ? (<Button type="button" variant="outline" size="icon-sm" data-testid={TID_V4_SPLIT_OPEN} onClick={() => runUserAction({
                    input: { featureId: "task.layout", action: "split_right", trigger: "button" },
                    operation: onSplitRight,
                    completed: { resultSource: "local_commit" },
                    failureStage: "pane_split",
                })} title={intl.formatMessage({ id: "v4Pane.splitRightTitle" })} aria-label={intl.formatMessage({ id: "v4Pane.splitRight" })} className="pointer-events-auto bg-[var(--color-popover)]/92 shadow-sm backdrop-blur-sm opacity-80 hover:opacity-100 transition-opacity">
              <Columns2Icon className="size-3.5"/>
            </Button>) : null}
          {onSplitDown ? (<Button type="button" variant="outline" size="icon-sm" data-testid={TID_V4_SPLIT_DOWN} onClick={() => runUserAction({
                    input: { featureId: "task.layout", action: "split_down", trigger: "button" },
                    operation: onSplitDown,
                    completed: { resultSource: "local_commit" },
                    failureStage: "pane_split",
                })} title={intl.formatMessage({ id: "v4Pane.splitDownTitle" })} aria-label={intl.formatMessage({ id: "v4Pane.splitDown" })} className="pointer-events-auto bg-[var(--color-popover)]/92 shadow-sm backdrop-blur-sm opacity-80 hover:opacity-100 transition-opacity">
              <Rows2Icon className="size-3.5"/>
            </Button>) : null}
          {onClosePane ? (<Button type="button" variant="outline" size="icon-sm" data-testid={TID_V4_SPLIT_CLOSE} onClick={() => runUserAction({
                    input: { featureId: "task.layout", action: "close_pane", trigger: "button" },
                    operation: onClosePane,
                    completed: { resultSource: "local_commit" },
                    failureStage: "pane_close",
                })} title={intl.formatMessage({ id: "v4Pane.closePaneTitle" })} aria-label={intl.formatMessage({ id: "v4Pane.closePane" })} className="pointer-events-auto bg-[var(--color-popover)]/92 shadow-sm backdrop-blur-sm opacity-80 hover:opacity-100 transition-opacity">
              <XIcon className="size-3.5"/>
            </Button>) : null}
        </div>) : null}
    </>);
}
export const ConversationHeader = memo(ConversationHeaderImpl);
