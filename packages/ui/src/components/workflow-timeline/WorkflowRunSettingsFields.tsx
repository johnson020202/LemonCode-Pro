import { useMemo, useRef, useState } from "react";
import { MinusIcon, PlusIcon } from "lucide-react";
import { LCODE_AGENT_PROVIDER, type LCodeConfigOption } from "@lcode/shared";
import { ThoughtLevelCycleControl } from "@/chat-input-toolbar/ThoughtLevelCycleControl.js";
import { ModelSpeedControl } from "@/chat-input-toolbar/ModelSpeedControl.js";
import { cn } from "@/components/lib/utils.js";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { MODEL_CONFIG_SELECT_BADGE_CLASS_NAME, ModelConfigSelect, type ModelSelectGroup, type ModelSelectGroupItem } from "@/ModelConfigSelect.js";
import { clampWorkflowRunSettingsBound } from "./workflowRunSettings.js";
const MODEL_ITEM_NEVER_LOCKED = () => false;
function FieldLabel({ children }: { children: string; }) {
    return <div className="text-ui-sm text-foreground-subtle">{children}</div>;
}
export function WorkflowRunSettingsModelField({ badge, disabled, groups, inheritedLabel, leadingItem, noCatalog, onLevelChange, onSpeedChange, onValueChange, thoughtOption, speeds, speed, triggerLabel, value, }: {
    badge?: { text: string; tone: "subtle" | "warning"; };
    disabled: boolean;
    groups: readonly ModelSelectGroup[];
    inheritedLabel?: string;
    leadingItem: ModelSelectGroupItem;
    noCatalog: boolean;
    onLevelChange: (level: string) => void;
    onSpeedChange: (speed: string) => void;
    onValueChange: (value: string) => void;
    thoughtOption: LCodeConfigOption | null;
    speeds: readonly string[];
    speed: string;
    triggerLabel: string;
    value: string;
}) {
    const { intl } = useLCodeIntl();
    const levelTriggerRef = useRef<HTMLSpanElement | null>(null);
    const [levelOpen, setLevelOpen] = useState(false);
    const [speedOpen, setSpeedOpen] = useState(false);
    const label = intl.formatMessage({ id: "chat.toolCall.workflow.run.settings.model" });
    const leadingItems = useMemo(() => [leadingItem], [leadingItem]);
    return (<div className="flex flex-col gap-1" data-testid="workflow-run-settings-model">
      <FieldLabel>{label}</FieldLabel>
      {noCatalog ? (<p className="text-ui-sm text-foreground-subtle">
          {intl.formatMessage({ id: "chat.toolCall.workflow.run.settings.model.noCatalog" })}
        </p>) : (<div className="min-w-0" data-model-current-value={value}>
          <ModelConfigSelect modelGroups={groups} normalizedValue={value} triggerLabel={triggerLabel} showManageModelsAction={false} lockReasonMessage="" isItemLocked={MODEL_ITEM_NEVER_LOCKED} onValueChange={onValueChange} leadingItems={leadingItems} contentSide="bottom" contentAlign="start" focusSelectorOnClose={null} labelVisibilityClassName="inline-flex min-w-0" triggerClassName="h-7 w-full min-w-0 justify-between rounded-md border border-input-border bg-input px-2 text-foreground hover:border-input-border-hover hover:bg-input focus-visible:border-input-border-focused focus-visible:bg-input-focused" triggerLabelClassName="inline-flex min-w-0 flex-1 truncate text-left" triggerTestId="workflow-run-settings-model-trigger" {...(badge === undefined
            ? {}
            : {
                triggerBadge: (<span className={cn(MODEL_CONFIG_SELECT_BADGE_CLASS_NAME, badge.tone === "warning" && "text-warning")} data-testid="workflow-run-settings-model-badge">
                      {badge.text}
                    </span>),
            })} disabled={disabled}/>
        </div>)}
      {inheritedLabel ? (<p className="text-ui-xs text-foreground-subtle" data-testid="workflow-run-inherited-options">
          {inheritedLabel}
        </p>) : null}
      <div className="grid grid-cols-2 gap-2 pt-1">
        {thoughtOption === null ? null : (<div className="flex min-w-0 flex-col gap-1">
            <FieldLabel>
              {intl.formatMessage({ id: "chat.toolbar.thoughtLevel.tooltip" })}
            </FieldLabel>
            <ThoughtLevelCycleControl intl={intl} option={thoughtOption} provider={LCODE_AGENT_PROVIDER} onCurrentValueCommit={onLevelChange} showInvalidCurrentValue disabled={disabled} open={disabled ? false : levelOpen} onOpenChange={setLevelOpen} triggerRef={levelTriggerRef} restoreFocusSelector={null} labelVisibilityClassName="inline-flex" triggerClassName="h-7 shrink-0 rounded-md border border-input-border bg-input px-2 text-foreground hover:border-input-border-hover hover:bg-input" onValueChange={onLevelChange}/>
          </div>)}
        {speeds.length === 0 ? null : (<div className="flex min-w-0 flex-col gap-1">
            <FieldLabel>{intl.formatMessage({ id: "chat.toolbar.speed.tooltip" })}</FieldLabel>
            <ModelSpeedControl values={speeds} value={speed} disabled={disabled} open={speedOpen} onOpenChange={setSpeedOpen} onValueChange={onSpeedChange} intl={intl} labelClassName="inline"/>
          </div>)}
      </div>
    </div>);
}
export function WorkflowRunSettingsBoundField({ bound, ceiling, disabled, onChange, }: { bound: number | null; ceiling: number | undefined; disabled: boolean; onChange: (bound: number) => void; }) {
    const { intl } = useLCodeIntl();
    const hint = ceiling === undefined
        ? undefined
        : bound !== null && bound >= ceiling
            ? intl.formatMessage({ id: "chat.toolCall.workflow.run.settings.limit.atCeiling" })
            : intl.formatMessage({ id: "chat.toolCall.workflow.run.settings.limit.ceiling" }, { n: ceiling });
    return (<div className="flex flex-col gap-1" data-testid="workflow-run-settings-bound">
      <FieldLabel>
        {intl.formatMessage({ id: "chat.toolCall.workflow.run.settings.limit" })}
      </FieldLabel>
      <div className="flex items-center gap-2">
        <InputGroup className="w-auto shrink-0">
          <InputGroupAddon align="inline-start">
            <InputGroupButton aria-label={intl.formatMessage({ id: "chat.toolCall.workflow.run.settings.limit.decrease", })} data-testid="workflow-run-settings-bound-decrease" disabled={disabled || bound === null || bound <= 1} onClick={() => bound !== null && onChange(clampWorkflowRunSettingsBound(bound - 1, ceiling))} size="icon-xs">
              <MinusIcon className="size-3.5"/>
            </InputGroupButton>
          </InputGroupAddon>
          <InputGroupInput aria-label={intl.formatMessage({ id: "chat.toolCall.workflow.run.settings.limit" })} className="h-7 w-9 px-0 text-center font-mono tabular-nums" data-testid="workflow-run-settings-bound-value" disabled={disabled} inputMode="numeric" onChange={(event) => {
            const parsed = Number.parseInt(event.target.value, 10);
            if (Number.isFinite(parsed))
                onChange(clampWorkflowRunSettingsBound(parsed, ceiling));
        }} placeholder="—" value={bound === null ? "" : String(bound)}/>
          <InputGroupAddon align="inline-end">
            <InputGroupButton aria-label={intl.formatMessage({ id: "chat.toolCall.workflow.run.settings.limit.increase", })} data-testid="workflow-run-settings-bound-increase" disabled={disabled || bound === null || (ceiling !== undefined && bound >= ceiling)} onClick={() => bound !== null && onChange(clampWorkflowRunSettingsBound(bound + 1, ceiling))} size="icon-xs">
              <PlusIcon className="size-3.5"/>
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        {hint === undefined ? null : (<span className="min-w-0 truncate text-ui-sm text-foreground-subtle">{hint}</span>)}
      </div>
    </div>);
}
