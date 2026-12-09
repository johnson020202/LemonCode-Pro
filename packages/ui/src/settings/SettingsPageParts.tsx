import type { CSSProperties, ReactNode } from "react";
import type { BundledTheme } from "shiki";
import { CodeBlock } from "@/components/ai-elements/code-block.js";
import { Card, CardContent } from "@/components/ui/card.js";
import { CODE_PREVIEW_THEME_OPTIONS, SETTINGS_PREVIEW_CODE } from "@/lib/codePreviewPreferences.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.js";
import { cn } from "@/components/lib/utils.js";
export const SETTINGS_FRAME_CONTENT_CLASSNAME = "mx-auto w-full max-w-4xl px-3 pb-8 pt-0 sm:px-4 lg:px-8 lg:pb-10";
export function ThemeSelect({ value, onValueChange, }: { value: BundledTheme; onValueChange: (value: BundledTheme) => void; }) {
    return (<Select value={value} onValueChange={(nextValue) => onValueChange(nextValue as BundledTheme)}>
      <SelectTrigger size="lg" className="w-64 min-w-0 max-w-full justify-between">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {CODE_PREVIEW_THEME_OPTIONS.map((option) => (<SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>))}
      </SelectContent>
    </Select>);
}
export function ThemePreviewCard({ mode, title, themeName, theme, isActive, showLineNumbers, wrapLongLines, fontSizePx, }: {
    mode: "light" | "dark";
    title: string;
    themeName: string;
    theme: BundledTheme;
    isActive: boolean;
    showLineNumbers: boolean;
    wrapLongLines: boolean;
    fontSizePx: number;
}) {
    const { intl } = useLCodeIntl();
    const previewSurfaceClassName = mode === "light" ? "ring-1 ring-black/5" : "ring-1 ring-white/8";
    const previewThemeStyle = {
        "--color-background": mode === "light" ? "#f8f8f8" : "#000000",
        "--color-card": mode === "light" ? "#f8f8f8" : "#1c1c1e",
        "--color-foreground": mode === "light" ? "#0d0d0d" : "#ffffff",
    } as CSSProperties;
    return (<div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <div className="text-ui-base font-semibold text-foreground">{title}</div>
          <div className="text-ui-base text-foreground-subtle">{themeName}</div>
        </div>
        <span className={`rounded-md px-2.5 py-1 text-ui-xs font-medium ${isActive ? "bg-selected text-foreground" : "bg-surface text-foreground-subtle"}`}>
          {intl.formatMessage({ id: isActive ? "settings.previewBadge.active" : `settings.previewBadge.${mode}`, })}
        </span>
      </div>
      <div className="p-2">
        <CodeBlock code={SETTINGS_PREVIEW_CODE} language="typescript" theme={theme} showLineNumbers={showLineNumbers} wrapLongLines={wrapLongLines} fontSizePx={fontSizePx} className={`overflow-hidden border-0 bg-background ${previewSurfaceClassName}`} style={previewThemeStyle}/>
      </div>
    </div>);
}
export function SettingsRow({ label, description, control, detail, controlLayout = "default", }: { label: ReactNode; description?: ReactNode; control: ReactNode; detail?: ReactNode; controlLayout?: "default" | "wide"; }) {
    return (<div className="min-w-0 border-t border-border px-4 py-3 first:border-t-0">
      <div className={cn("grid min-w-0 grid-cols-1 items-center gap-4", controlLayout === "wide"
            ? "md:grid-cols-[minmax(0,1fr)_280px]"
            : "md:grid-cols-[minmax(0,1fr)_192px]")}>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="text-ui-base font-medium text-foreground">{label}</div>
          {description ? (<div className="mt-1 text-ui-base leading-6 text-foreground-subtle">{description}</div>) : null}
        </div>
        <div className={cn("flex w-full min-w-0 max-w-full flex-wrap items-center justify-start gap-2 [overflow-wrap:anywhere] md:flex-nowrap md:justify-end", "max-md:[&>*]:min-w-0 max-md:[&>*]:max-w-full max-md:[&_.flex:has(>[data-slot=button])]:flex-wrap max-md:[&_[data-slot=button]]:h-auto max-md:[&_[data-slot=button]]:min-h-8 max-md:[&_[data-slot=button]]:max-w-full max-md:[&_[data-slot=button]]:whitespace-normal")}>
          {controlLayout === "wide" ? detail : null}
          {control}
        </div>
      </div>
      {detail && controlLayout !== "wide" ? (<div className="mt-3 min-w-0 max-w-full [overflow-wrap:anywhere]">{detail}</div>) : null}
    </div>);
}
export function SettingsGroupCard({ children }: { children: ReactNode; }) {
    return (<Card className="overflow-hidden rounded-xl border border-border bg-card py-0 shadow-none">
      <CardContent className="space-y-0 px-0">{children}</CardContent>
    </Card>);
}
export function SettingsBadge({ children }: { children: ReactNode; }) {
    return (<span className="rounded-md bg-surface px-2.5 py-1 text-ui-base font-medium text-foreground-subtle">
      {children}
    </span>);
}
export function getThemeOptionLabel(value: BundledTheme): string {
    return CODE_PREVIEW_THEME_OPTIONS.find((option) => option.value === value)?.label ?? value;
}
