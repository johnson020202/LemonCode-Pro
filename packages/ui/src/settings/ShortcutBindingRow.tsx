import { Keyboard, Pencil, Trash2 } from "lucide-react";
import type { ShortcutCommandEntry, ShortcutCommandId } from "@lcode/shared";
import { Button } from "@/components/ui/button.js";
import { Kbd, KbdGroup } from "@/components/ui/kbd.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { formatShortcutBindingLabelParts } from "@/shortcuts/label.js";
export interface RecordingState {
    commandId: ShortcutCommandId;
    mode: "replace" | "add";
    bindingIndex: number | null;
    preview: string | null;
    error: string | null;
    conflictBinding: string | null;
}
interface ShortcutBindingRowProps {
    entry: ShortcutCommandEntry;
    commandLabel: string;
    bindings: readonly string[];
    isOverridden: boolean;
    isRecording: boolean;
    recording: RecordingState | null;
    menuChannelUnavailable: boolean;
    onRecord: (bindingIndex: number | null) => void;
    onSteal: (binding: string) => void;
    onClearAll: () => void;
}
export function ShortcutBindingRow({ entry, commandLabel, bindings, isOverridden, isRecording, recording, menuChannelUnavailable, onRecord, onSteal, onClearAll, }: ShortcutBindingRowProps) {
    const { intl } = useLCodeIntl();
    const conflictBinding = isRecording ? recording?.conflictBinding : null;
    function renderRecorder() {
        return (<span className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-2">
          <Keyboard className="size-4 text-foreground-subtle"/>
          <kbd ref={(el) => {
                el?.focus();
            }} tabIndex={-1} className="w-fit rounded-md bg-surface px-2 py-1 font-mono text-ui-sm outline-none">
            {recording?.preview ?? intl.formatMessage({ id: "settings.shortcuts.recording" })}
          </kbd>
        </span>
        {recording?.error ? (<span className="text-ui-sm text-destructive" data-testid={`settings-shortcut-error-${entry.id}`}>
            {recording.error}
          </span>) : (<span className="text-ui-xs text-foreground-subtlest">
            {intl.formatMessage({ id: "settings.shortcuts.recordingHint" })}
          </span>)}
        {conflictBinding ? (<Button variant="outline" size="xs" className="w-fit" data-testid={`settings-shortcut-steal-${entry.id}`} onClick={() => onSteal(conflictBinding)}>
            {intl.formatMessage({ id: "settings.shortcuts.stealConfirm" })}
          </Button>) : null}
      </span>);
    }
    function renderBinding(binding: string, index: number) {
        return (<span key={binding} className="flex items-center gap-1.5">
        <button type="button" disabled={menuChannelUnavailable} className="w-fit rounded-lg px-0 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-4 disabled:cursor-not-allowed disabled:opacity-60" aria-label={intl.formatMessage({ id: "settings.shortcuts.rebindAria" }, { command: commandLabel })} data-testid={`settings-shortcut-bind-${entry.id}-${index}`} onClick={() => onRecord(index)}>
          <KbdGroup>
            {formatShortcutBindingLabelParts(binding).map((part, partIndex) => (<Kbd key={`${part}-${partIndex}`} className={isOverridden ? "text-brand" : undefined}>
                {part}
              </Kbd>))}
          </KbdGroup>
        </button>
        <Button variant="ghost" size="icon-sm" disabled={menuChannelUnavailable} aria-label={intl.formatMessage({ id: "settings.shortcuts.rebindAria" }, { command: commandLabel })} data-testid={`settings-shortcut-edit-${entry.id}-${index}`} onClick={() => onRecord(index)}>
          <Pencil className="size-3.5"/>
        </Button>
      </span>);
    }
    return (<div className="flex flex-col gap-2 border-t border-border px-3.5 py-3 text-ui-base first:border-t-0 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_80px_72px] md:items-center md:gap-0 md:px-4 md:first:border-t" data-testid={`settings-shortcut-row-${entry.id}`}>
      <span className="flex min-w-0 items-center justify-between gap-2 md:contents">
        <span className="flex min-w-0 flex-1 items-center md:flex-none">
          <span className="min-w-0 break-words font-medium md:truncate md:font-normal">
            {commandLabel}
          </span>
        </span>
        
        <span className="shrink-0 text-ui-xs text-foreground-subtle md:order-3 md:text-ui-sm" data-testid={`settings-shortcut-scope-${entry.id}`}>
          {entry.scope === "composer"
            ? intl.formatMessage({ id: "settings.shortcuts.scopeComposer" })
            : intl.formatMessage({ id: "settings.shortcuts.scopeGlobal" })}
        </span>
      </span>
      <div className="flex min-w-0 items-center justify-between gap-2 md:contents">
        <span className="flex min-w-0 flex-1 flex-col items-start gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:order-2 md:flex-none md:overflow-visible">
          {bindings.map((binding, index) => isRecording && recording?.mode === "replace" && recording.bindingIndex === index
            ? renderRecorder()
            : renderBinding(binding, index))}
          
          {isRecording && recording?.mode === "replace" && recording?.bindingIndex === null
            ? renderRecorder()
            : null}
          {bindings.length === 0 && !isRecording ? (<button type="button" disabled={menuChannelUnavailable} className="w-fit rounded-lg px-0 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-4 disabled:cursor-not-allowed disabled:opacity-60" aria-label={intl.formatMessage({ id: "settings.shortcuts.rebindAria" }, { command: commandLabel })} data-testid={`settings-shortcut-bind-${entry.id}-unassigned`} onClick={() => onRecord(null)}>
              <Kbd>{intl.formatMessage({ id: "settings.shortcuts.notSet" })}</Kbd>
            </button>) : null}
        </span>
        <Button variant="ghost" size="icon" aria-label={intl.formatMessage({ id: "settings.shortcuts.clearAria" }, { command: commandLabel })} disabled={menuChannelUnavailable || bindings.length === 0} onClick={onClearAll} className="shrink-0 md:order-4" data-testid={`settings-shortcut-clear-${entry.id}`}>
          <Trash2 className="size-4"/>
        </Button>
      </div>
    </div>);
}
