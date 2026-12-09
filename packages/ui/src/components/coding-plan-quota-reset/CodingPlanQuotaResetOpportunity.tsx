import { GiftIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { CodingPlanQuotaResetDialog, formatCodingPlanQuotaResetCountdown, type CodingPlanQuotaResetDialogConfig } from "@/components/coding-plan-quota-reset/CodingPlanQuotaResetDialog.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
export type { CodingPlanQuotaResetDialogConfig } from "@/components/coding-plan-quota-reset/CodingPlanQuotaResetDialog.js";
function getRemainingSeconds(expiresAt: number | null): number {
    if (expiresAt == null) {
        return 0;
    }
    return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
}
export function CodingPlanQuotaResetOpportunity({ count, dialog, dialogOpen, expiresAt, onDialogOpenChange, placement = "tooltip", visible, }: {
    count: number;
    dialog?: CodingPlanQuotaResetDialogConfig;
    dialogOpen?: boolean;
    expiresAt: number | null;
    onDialogOpenChange?: (open: boolean) => void;
    placement?: "inline" | "tooltip";
    visible: boolean;
}) {
    const { intl } = useLCodeIntl();
    const [remainingSeconds, setRemainingSeconds] = useState(() => getRemainingSeconds(expiresAt));
    const [uncontrolledDialogOpen, setUncontrolledDialogOpen] = useState(false);
    const resolvedDialogOpen = dialogOpen ?? uncontrolledDialogOpen;
    const setDialogOpen = onDialogOpenChange ?? setUncontrolledDialogOpen;
    const hasMultipleOpportunities = count > 1;
    useEffect(() => {
        setRemainingSeconds(getRemainingSeconds(expiresAt));
        if (!visible || hasMultipleOpportunities) {
            return;
        }
        const timer = window.setInterval(() => {
            setRemainingSeconds(getRemainingSeconds(expiresAt));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [expiresAt, hasMultipleOpportunities, visible]);
    const opportunityLabel = intl.formatMessage({ id: "codingPlan.quotaReset.opportunity" }, { count });
    const countdownLabel = intl.formatMessage({ id: "codingPlan.quotaReset.expiresIn" }, { time: formatCodingPlanQuotaResetCountdown(remainingSeconds, intl.formatMessage) });
    const openDialogLabel = intl.formatMessage({ id: "codingPlan.quotaReset.openDialog" }, { count });
    const label = hasMultipleOpportunities ? openDialogLabel : opportunityLabel;
    const effectiveVisible = visible && (hasMultipleOpportunities || resolvedDialogOpen || remainingSeconds > 0);
    const commonClassName = [
        "inline-flex h-5 shrink-0 items-center overflow-hidden whitespace-nowrap rounded-full bg-interaction-confirmation-surface px-1.5 text-ui-sm font-medium text-interaction-confirmation-foreground",
        "transition-[max-width,opacity,padding,background-color] duration-200 motion-reduce:transition-none",
        effectiveVisible ? "max-w-64 opacity-100" : "pointer-events-none max-w-0 px-0 opacity-0",
    ].join(" ");
    const badgeBody = (<>
      <span className="inline-flex min-w-0 items-center gap-1">
        <GiftIcon className="size-3 shrink-0" aria-hidden="true"/>
        <span className="truncate">{label}</span>
      </span>
      {placement === "inline" && !hasMultipleOpportunities ? (<span className="ml-2 shrink-0 font-normal text-interaction-confirmation-foreground/80 tabular-nums">
          {countdownLabel}
        </span>) : null}
    </>);
    if (dialog) {
        const button = (<button type="button" aria-label={label} aria-hidden={!effectiveVisible} className={`${commonClassName} hover:bg-interaction-confirmation-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50`} data-reset-opportunity="true" tabIndex={effectiveVisible ? 0 : -1} onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (effectiveVisible)
                    setDialogOpen(true);
            }}>
        {badgeBody}
      </button>);
        return (<>
        {placement === "tooltip" && !hasMultipleOpportunities ? (<ControlHintTooltip title={countdownLabel}>{button}</ControlHintTooltip>) : (button)}
        <CodingPlanQuotaResetDialog config={dialog} open={resolvedDialogOpen} onOpenChange={setDialogOpen}/>
      </>);
    }
    const content = (<span aria-hidden={!effectiveVisible} data-reset-opportunity="true" className={commonClassName}>
      {badgeBody}
    </span>);
    if (placement === "inline") {
        return content;
    }
    return <ControlHintTooltip title={countdownLabel}>{content}</ControlHintTooltip>;
}
