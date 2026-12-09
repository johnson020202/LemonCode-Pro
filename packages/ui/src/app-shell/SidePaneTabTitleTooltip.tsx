import { useEffect, useState, type ReactNode } from "react";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { TooltipProvider } from "@/components/ui/tooltip.js";
const SIDE_PANE_TAB_TOOLTIP_DELAY_MS = 1500;
export function SidePaneTabTitleTooltip({ children, isDragging, title, }: { children: ReactNode; isDragging: boolean; title: string; }) {
    const [isOpen, setIsOpen] = useState(false);
    useEffect(() => {
        if (isDragging) {
            setIsOpen(false);
        }
    }, [isDragging]);
    return (<TooltipProvider delayDuration={SIDE_PANE_TAB_TOOLTIP_DELAY_MS} skipDelayDuration={0}>
      <ControlHintTooltip title={title} side="bottom" triggerClassName="shrink" open={isOpen && !isDragging} onOpenChange={(open) => setIsOpen(isDragging ? false : open)}>
        {children}
      </ControlHintTooltip>
    </TooltipProvider>);
}
