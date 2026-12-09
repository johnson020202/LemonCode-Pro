import { BookMarked, Plus, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
export interface PromptLibraryItem { id: string; title: string; content: string; builtin?: boolean; }
const STORAGE_KEY = "lcode-prompt-library-items";
const BUILTIN_PROMPTS_ZH: readonly PromptLibraryItem[] = [
    {
        id: "builtin-review",
        title: "\u4EE3\u7801\u5BA1\u67E5\u4E0E\u9690\u60A3\u6392\u67E5",
        content: "\u8BF7\u5BA1\u67E5\u5F53\u524D\u6539\u52A8\uFF0C\u91CD\u70B9\u68C0\u67E5\u8FB9\u754C\u6761\u4EF6\u3001\u9519\u8BEF\u5904\u7406\u3001\u5E76\u53D1\u7ADE\u4E89\u4E0E\u5B89\u5168\u9690\u60A3\uFF0C\u5E76\u7ED9\u51FA\u6700\u5C0F\u4FEE\u590D\u5EFA\u8BAE\u3002",
        builtin: true,
    },
    {
        id: "builtin-debug",
        title: "\u5B9A\u4F4D\u5E76\u4FEE\u590D\u62A5\u9519",
        content: "\u8BF7\u5206\u6790\u5F53\u524D\u62A5\u9519\u7684\u6839\u56E0\uFF0C\u7ED9\u51FA\u590D\u73B0\u8DEF\u5F84\u4E0E\u6700\u5C0F\u53EF\u9A8C\u8BC1\u7684\u4FEE\u590D\u65B9\u6848\uFF0C\u5E76\u8FD0\u884C\u76F8\u5173\u6D4B\u8BD5\u786E\u8BA4\u901A\u8FC7\u3002",
        builtin: true,
    },
    {
        id: "builtin-test",
        title: "\u8865\u5145\u5355\u5143\u6D4B\u8BD5",
        content: "\u8BF7\u4E3A\u6700\u8FD1\u4FEE\u6539\u7684\u6838\u5FC3\u903B\u8F91\u8865\u5145\u8986\u76D6\u6B63\u5E38\u4E0E\u5F02\u5E38\u8FB9\u754C\u7684\u5355\u5143\u6D4B\u8BD5\uFF0C\u5E76\u6267\u884C\u6D4B\u8BD5\u9A8C\u8BC1\u5168\u90E8\u901A\u8FC7\u3002",
        builtin: true,
    },
    {
        id: "builtin-summary",
        title: "\u603B\u7ED3\u5F53\u524D\u8FDB\u5EA6",
        content: "\u8BF7\u7528\u7B80\u660E\u5217\u8868\u603B\u7ED3\u5F53\u524D\u5DF2\u5B8C\u6210\u6539\u52A8\u3001\u9A8C\u8BC1\u7ED3\u679C\u4EE5\u53CA\u5269\u4F59\u5F85\u529E\u4E8B\u9879\u3002",
        builtin: true,
    },
];
const BUILTIN_PROMPTS_EN: readonly PromptLibraryItem[] = [
    {
        id: "builtin-review",
        title: "Code review",
        content: "Review the current changes focusing on edge cases, error handling, concurrency, and security risks.",
        builtin: true,
    },
    {
        id: "builtin-debug",
        title: "Root cause & fix",
        content: "Diagnose the root cause of this error, implement a minimal fix, and run relevant tests to verify.",
        builtin: true,
    },
    {
        id: "builtin-test",
        title: "Add unit tests",
        content: "Add unit tests covering normal and edge cases for the recent changes and verify they pass.",
        builtin: true,
    },
    {
        id: "builtin-summary",
        title: "Summarize progress",
        content: "Summarize what is completed, what was verified, and what remains.",
        builtin: true,
    },
];
function readCustomPrompts(): PromptLibraryItem[] {
    if (typeof window === "undefined")
        return [];
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw)
            return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed))
            return [];
        return parsed
            .filter((item): item is PromptLibraryItem => Boolean(item) &&
            typeof item === "object" &&
            typeof (item as PromptLibraryItem).id === "string" &&
            typeof (item as PromptLibraryItem).title === "string" &&
            typeof (item as PromptLibraryItem).content === "string")
            .map((item) => ({ id: item.id, title: item.title, content: item.content, builtin: false, }));
    }
    catch {
        return [];
    }
}
function writeCustomPrompts(items: readonly PromptLibraryItem[]): void {
    if (typeof window === "undefined")
        return;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.map(({ id, title, content }) => ({ id, title, content }))));
    }
    catch {
    }
}
export function PromptLibraryControl({ disabled = false, onInsertPrompt, }: { disabled?: boolean; onInsertPrompt: (content: string) => void; }) {
    const { intl, locale } = useLCodeIntl();
    const [open, setOpen] = useState(false);
    const [adding, setAdding] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");
    const [contentDraft, setContentDraft] = useState("");
    const [customPrompts, setCustomPrompts] = useState<PromptLibraryItem[]>(() => readCustomPrompts());
    const builtinPrompts = useMemo(() => (locale.startsWith("zh") ? BUILTIN_PROMPTS_ZH : BUILTIN_PROMPTS_EN), [locale]);
    const allPrompts = useMemo(() => [...customPrompts, ...builtinPrompts], [customPrompts, builtinPrompts]);
    const handleSelectPrompt = useCallback((item: PromptLibraryItem) => {
        onInsertPrompt(item.content);
        setOpen(false);
    }, [onInsertPrompt]);
    const handleSaveCustom = useCallback(() => {
        const title = titleDraft.trim();
        const content = contentDraft.trim();
        if (!title || !content)
            return;
        const next: PromptLibraryItem[] = [ { id: `custom-${Date.now()}`, title, content, builtin: false }, ...customPrompts, ];
        setCustomPrompts(next);
        writeCustomPrompts(next);
        setTitleDraft("");
        setContentDraft("");
        setAdding(false);
    }, [contentDraft, customPrompts, titleDraft]);
    const handleDeleteCustom = useCallback((id: string) => {
        const next = customPrompts.filter((item) => item.id !== id);
        setCustomPrompts(next);
        writeCustomPrompts(next);
    }, [customPrompts]);
    const label = intl.formatMessage({ id: "chat.toolbar.prompts.label" });
    return (<Popover open={open} onOpenChange={(nextOpen) => {
            setOpen(nextOpen);
            if (!nextOpen) {
                setAdding(false);
            }
        }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" disabled={disabled} data-testid="composer-prompt-library-trigger" aria-label={label} className="h-7 gap-1 px-2 text-ui-xs text-foreground-subtle hover:text-foreground @max-sm/composer:size-7 @max-sm/composer:px-0">
          <BookMarked className="size-3.5 shrink-0" aria-hidden="true"/>
          <span className="hidden @sm/composer:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 max-w-[calc(100vw-2rem)] gap-2.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-ui-sm font-medium text-foreground">
            {intl.formatMessage({ id: "chat.toolbar.prompts.title" })}
          </span>
          {!adding ? (<Button type="button" variant="outline" size="sm" className="h-7 gap-1 px-2 text-ui-xs" data-testid="prompt-library-add-toggle" onClick={() => setAdding(true)}>
              <Plus className="size-3" aria-hidden="true"/>
              {intl.formatMessage({ id: "chat.toolbar.prompts.add" })}
            </Button>) : null}
        </div>
        {adding ? (<div className="space-y-2 rounded-lg border border-border bg-muted/30 p-2.5">
            <Input value={titleDraft} onChange={(event) => setTitleDraft(event.target.value)} placeholder={intl.formatMessage({ id: "chat.toolbar.prompts.titlePlaceholder" })} className="h-8 text-ui-xs" data-testid="prompt-library-title-input"/>
            <textarea value={contentDraft} onChange={(event) => setContentDraft(event.target.value)} placeholder={intl.formatMessage({ id: "chat.toolbar.prompts.contentPlaceholder" })} rows={3} data-testid="prompt-library-content-input" className="w-full resize-none rounded-md border border-input bg-background px-2.5 py-1.5 text-ui-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"/>
            <div className="flex justify-end gap-1.5">
              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-ui-xs" onClick={() => setAdding(false)}>
                {intl.formatMessage({ id: "chat.toolbar.prompts.cancel" })}
              </Button>
              <Button type="button" size="sm" className="h-7 px-2.5 text-ui-xs" disabled={!titleDraft.trim() || !contentDraft.trim()} data-testid="prompt-library-save-button" onClick={handleSaveCustom}>
                {intl.formatMessage({ id: "chat.toolbar.prompts.save" })}
              </Button>
            </div>
          </div>) : null}
        <div className="max-h-64 space-y-1 overflow-y-auto pr-0.5">
          {allPrompts.map((item) => (<div key={item.id} className="group flex items-start gap-1.5 rounded-lg border border-transparent p-1.5 transition-colors hover:border-border hover:bg-muted/50">
              <button type="button" className="min-w-0 flex-1 text-left" data-testid={`prompt-library-item-${item.id}`} onClick={() => handleSelectPrompt(item)}>
                <div className="truncate text-ui-xs font-medium text-foreground">{item.title}</div>
                <div className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-foreground-subtle">
                  {item.content}
                </div>
              </button>
              {!item.builtin ? (<button type="button" aria-label={intl.formatMessage({ id: "chat.toolbar.prompts.delete" })} className="shrink-0 rounded p-1 text-foreground-subtle hover:bg-destructive/10 hover:text-destructive" onClick={() => handleDeleteCustom(item.id)}>
                  <Trash2 className="size-3.5" aria-hidden="true"/>
                </button>) : null}
            </div>))}
        </div>
      </PopoverContent>
    </Popover>);
}
