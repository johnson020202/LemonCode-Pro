import { memo } from "react";
import { TID_V4_PANE_WORKSPACE_BADGE, TID_V4_SESSION_TITLE, TID_V4_SPLIT_CLOSE } from "@lcode/shared";
import { XIcon } from "lucide-react";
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
function ConversationHeaderImpl({ title, onClosePane, workspaceBadge }: ConversationHeaderProps) {
    const { intl } = useLCodeIntl();
    const hasFloatingActions = Boolean(workspaceBadge) || Boolean(onClosePane);
    return (<>
      <span data-testid={TID_V4_SESSION_TITLE} data-title={title} className="sr-only"/>
      {hasFloatingActions ? (<div data-v4-pane-actions="floating" className="pointer-events-none absolute left-2 top-2 z-20 flex max-w-[calc(100%-1rem)] items-center gap-1">
          {workspaceBadge ? (<span data-testid={TID_V4_PANE_WORKSPACE_BADGE} data-remote={workspaceBadge.remote ? "true" : "false"} title={workspaceBadge.workspacePath} className="pointer-events-auto flex h-7 max-w-[10rem] shrink items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-popover)] px-2 font-mono text-ui-base text-[var(--color-foreground-subtle)] shadow-md">
              <span className="truncate">{workspaceBadge.label}</span>
              {workspaceBadge.remote ? (<span className="shrink-0">{intl.formatMessage({ id: "v4Pane.remote" })}</span>) : null}
            </span>) : null}
          
          
          
          {onClosePane ? (<Button type="button" variant="outline" size="icon-md" data-testid={TID_V4_SPLIT_CLOSE} onClick={() => runUserAction({
                    input: { featureId: "task.layout", action: "close_pane", trigger: "button" },
                    operation: onClosePane,
                    completed: { resultSource: "local_commit" },
                    failureStage: "pane_close",
                })} title={intl.formatMessage({ id: "v4Pane.closePaneTitle" })} aria-label={intl.formatMessage({ id: "v4Pane.closePane" })} className="pointer-events-auto bg-[var(--color-popover)] shadow-md">
              <XIcon className="size-4"/>
            </Button>) : null}
        </div>) : null}
    </>);
}
export const ConversationHeader = memo(ConversationHeaderImpl);
