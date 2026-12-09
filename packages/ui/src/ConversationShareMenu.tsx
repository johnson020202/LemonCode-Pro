import { ShareIcon } from "lucide-react";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { useConversationShareSelectionStore } from "@/store/conversationShareSelectionStore.js";
import { WINDOWS_CAPTION_CONTROL_CLASS } from "@/windowCaptionControls.js";
export function ConversationShareMenu({ taskId, useWindowsCaptionSpacing = false, }: { taskId: string; useWindowsCaptionSpacing?: boolean; }) {
    const { intl } = useLCodeIntl();
    const setScope = useConversationShareSelectionStore((state) => state.setScope);
    const finishSelection = useConversationShareSelectionStore((state) => state.finishSelection);
    const publishing = useConversationShareSelectionStore((state) => state.dockStates[taskId]?.publishing ?? false);
    const showTimeline = useConversationShareSelectionStore((state) => state.showTimeline);
    const active = useConversationShareSelectionStore((state) => state.drafts[taskId]?.scope === "partial");
    const handleClick = () => {
        const currentState = useConversationShareSelectionStore.getState();
        const currentlyActive = currentState.drafts[taskId]?.scope === "partial";
        if (currentState.dockStates[taskId]?.publishing)
            return;
        logger.debug("[conversation-share] \u9876\u680F\u5165\u53E3\u5207\u6362\u5206\u4EAB", { taskId, alreadyActive: currentlyActive, });
        if (currentlyActive) {
            finishSelection(taskId);
        }
        else {
            setScope(taskId, "partial");
            showTimeline(taskId);
        }
    };
    const trigger = (<Button type="button" variant="ghost" size="icon-md" className={cn("text-foreground hover:bg-hover hover:text-foreground [app-region:no-drag]", useWindowsCaptionSpacing ? "ml-3" : "ml-2.5", useWindowsCaptionSpacing && WINDOWS_CAPTION_CONTROL_CLASS, active && "bg-selected")} aria-label={intl.formatMessage({ id: "conversationShare.trigger" })} data-testid="conversation-share-trigger" aria-pressed={active} disabled={publishing} onClick={handleClick}>
      <ShareIcon className="size-4"/>
    </Button>);
    return active ? (trigger) : (<ControlHintTooltip title={intl.formatMessage({ id: "conversationShare.trigger" })} side="bottom">
      {trigger}
    </ControlHintTooltip>);
}
