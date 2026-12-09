import { Repeat2Icon } from "lucide-react";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import type { TimelineStation } from "./timeline-model.js";
export function StationMeta({ station }: { station: TimelineStation; }) {
    const { intl } = useLCodeIntl();
    const showRounds = station.onLoop && station.rounds > 0;
    if (!showRounds && station.fraction === undefined)
        return null;
    return (<span className="flex shrink-0 items-center gap-1.5 font-mono text-ui-xs tabular-nums text-foreground-subtlest">
      {showRounds ? (<span className="flex items-center gap-1" data-testid="workflow-timeline-rounds" title={intl.formatMessage({ id: "chat.toolCall.workflow.timeline.rounds" }, { count: station.rounds })}>
          <Repeat2Icon aria-hidden className="size-2.5"/>
          {station.rounds}
        </span>) : null}
      {showRounds && station.fraction !== undefined ? <span aria-hidden>·</span> : null}
      {station.fraction === undefined ? null : (<span className="text-ui-sm" data-testid="workflow-timeline-fraction">
          {station.fraction.settled}/{station.fraction.observed}
        </span>)}
    </span>);
}
