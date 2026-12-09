import { AlertTriangle, InfoIcon } from "lucide-react";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { setPendingSettingsSection } from "@/lib/settingsNavigation.js";
import { formatUsageErrorMessage, isUsageCredentialError, isUsageTeamPlanBusinessError } from "@/lib/usageErrorCopy.js";
export function UsageStatsErrorNotice({ error }: { error: string; }) {
    const { intl } = useLCodeIntl();
    const usageErrorIsTeamPlanBusiness = isUsageTeamPlanBusinessError(error);
    const usageErrorIsCredential = !usageErrorIsTeamPlanBusiness && isUsageCredentialError(error);
    return (<div className="flex min-w-0 flex-wrap items-center gap-1.5 text-ui-base">
      <div className="flex min-w-0 max-w-full items-baseline gap-1.5">
        {usageErrorIsTeamPlanBusiness ? (<InfoIcon className="size-3 shrink-0 text-warning" aria-hidden="true"/>) : (<AlertTriangle className={cn("size-3 shrink-0", usageErrorIsCredential ? "text-warning" : "text-destructive")} aria-hidden="true"/>)}
        <span className={cn("min-w-0 wrap-anywhere", usageErrorIsTeamPlanBusiness
            ? "text-warning"
            : usageErrorIsCredential
                ? "text-foreground"
                : "text-destructive")}>
          {formatUsageErrorMessage(intl, "stats", error)}
        </span>
      </div>
      {usageErrorIsCredential ? (<Button type="button" size="sm" variant="outline" className="h-auto min-h-7 min-w-0 max-w-full rounded-md bg-background py-1 whitespace-normal wrap-anywhere" onClick={() => setPendingSettingsSection("modelProvider")}>
          {intl.formatMessage({ id: "settings.usage.checkApiKey" })}
        </Button>) : null}
    </div>);
}
