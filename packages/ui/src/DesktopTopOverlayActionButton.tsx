import type { ComponentProps, ReactNode, RefObject } from "react";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
interface DesktopTopOverlayActionButtonProps {
    title: string;
    ariaLabel: string;
    children: ReactNode;
    shortcut?: string;
    disabled?: boolean;
    onClick: () => void;
    onMouseEnter?: () => void;
    side?: ComponentProps<typeof ControlHintTooltip>["side"];
    buttonClassName?: string;
    testId?: string;
    buttonRef?: RefObject<HTMLButtonElement | null>;
    ariaExpanded?: boolean;
    ariaControls?: string;
}
export function DesktopTopOverlayActionButton({ title, ariaLabel, children, shortcut, disabled, onClick, onMouseEnter, side = "bottom", buttonClassName, testId, buttonRef, ariaExpanded, ariaControls, }: DesktopTopOverlayActionButtonProps) {
    return (<ControlHintTooltip title={title} shortcut={shortcut} side={side}>
      <Button ref={buttonRef} type="button" variant="ghost" size="icon-md" className={cn("[app-region:no-drag] transition-colors", buttonClassName)} data-testid={testId} aria-label={ariaLabel} aria-expanded={ariaExpanded} aria-controls={ariaControls} disabled={disabled} onClick={() => onClick()} onMouseEnter={onMouseEnter}>
        {children}
      </Button>
    </ControlHintTooltip>);
}
