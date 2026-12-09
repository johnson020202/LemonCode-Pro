import { memo, useEffect, useMemo, useState } from "react";
import {
    BrainIcon,
    CheckCircle2Icon,
    ChevronRightIcon,
    CircleIcon,
    ClockIcon,
    Loader2Icon,
    OctagonAlertIcon,
} from "lucide-react";
import {
    extractPlanStepsFromToolInput,
    extractPlanStepsFromToolOutput,
    TID_CHAT_ASSISTANT_HISTORY_TRIGGER,
    testId,
    type LCodePlanStep,
    type Locale,
} from "@lcode/shared";
import type { ReasoningRow, ToolCallRow } from "@lcode/shared/lcode-protocol-v4";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible.js";
import { cn } from "@/components/lib/utils.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { isExecuteToolCall, isExploreToolCall } from "@/lib/exploreToolCall.js";
import { resolveToolCallIdentity } from "@/lib/toolIdentity.js";
import type { AssistantWorkRow, ConversationTurnWorkSegment } from "@/v4/conversationTurnRenderUnits.js";
import { formatConversationWorkDuration } from "@/v4/conversationWorkDuration.js";
import { toolCallRowToLegacyNode } from "@/v4/toolCallRowAdapter.js";

interface SynthesizedMilestone {
    id: string;
    title: string;
    status: "completed" | "in_progress" | "pending";
}

interface SegmentExecutionSummary {
    totalSteps: number;
    completedSteps: number;
    exploreCount: number;
    editCount: number;
    execCount: number;
    agentCount: number;
    reasoningCount: number;
    focusText: string | null;
    planSteps: LCodePlanStep[] | null;
    milestones: SynthesizedMilestone[];
}

function basenameOfPath(raw: string): string {
    const trimmed = raw.trim().replace(/[\\/]+$/u, "");
    const parts = trimmed.split(/[\\/]/u);
    return parts[parts.length - 1] || trimmed;
}

function tryReadToolStringField(row: ToolCallRow, keys: readonly string[]): string | null {
    const candidates: unknown[] = [row.input];
    if (row.inputText && row.inputText.trim().startsWith("{")) {
        try {
            candidates.push(JSON.parse(row.inputText));
        } catch {
            // partial streaming JSON
        }
    }
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
        const rec = candidate as Record<string, unknown>;
        for (const k of keys) {
            const v = rec[k];
            if (typeof v === "string" && v.trim()) {
                return v.trim();
            }
        }
    }
    return null;
}

function describeToolFocus(row: ToolCallRow, isZh: boolean): string {
    const legacy = toolCallRowToLegacyNode(row).toolCall;
    const identity = resolveToolCallIdentity(legacy);
    const fileTarget = tryReadToolStringField(row, [
        "file_path",
        "filePath",
        "path",
        "Path",
        "target_file",
        "notebook_path",
    ]);
    const cmdTarget = tryReadToolStringField(row, [
        "description",
        "toolSummary",
        "command",
        "CommandLine",
        "cmd",
    ]);
    const queryTarget = tryReadToolStringField(row, ["pattern", "query", "url", "prompt"]);

    if (identity.family === "file-write") {
        const name = fileTarget ? basenameOfPath(fileTarget) : row.toolName;
        return isZh ? `修改文件 ${name}` : `Editing ${name}`;
    }
    if (isExecuteToolCall({ kind: legacy.kind, input: legacy.input })) {
        const shortCmd = cmdTarget
            ? cmdTarget.split("\n")[0]!.trim().slice(0, 64)
            : row.toolName;
        return isZh ? `执行命令: ${shortCmd}` : `Running: ${shortCmd}`;
    }
    if (isExploreToolCall({ kind: legacy.kind, input: legacy.input })) {
        if (fileTarget) {
            return isZh ? `读取 ${basenameOfPath(fileTarget)}` : `Reading ${basenameOfPath(fileTarget)}`;
        }
        if (queryTarget) {
            return isZh
                ? `检索 "${queryTarget.slice(0, 44)}"`
                : `Searching "${queryTarget.slice(0, 44)}"`;
        }
        return isZh ? "检索与分析项目代码" : "Inspecting project files";
    }
    if (row.toolName === "TodoWrite") {
        return isZh ? "更新任务执行步骤清单" : "Updating execution checklist";
    }
    return legacy.title?.trim() || row.toolName;
}

function extractCleanReasoningHeadline(text: string): string | null {
    const lines = text
        .replace(/\r\n?/gu, "\n")
        .split("\n")
        .map((l) => l.replace(/^[#>*\-\d.\s`]+/u, "").trim())
        .filter((l) => l.length >= 4);
    if (lines.length === 0) return null;
    const latest = lines[lines.length - 1]!;
    return latest.length > 76 ? `${latest.slice(0, 76)}…` : latest;
}

function summarizeSegmentExecution(
    rows: readonly AssistantWorkRow[],
    isRunning: boolean,
    isZh: boolean,
): SegmentExecutionSummary {
    let totalSteps = 0;
    let completedSteps = 0;
    let exploreCount = 0;
    let editCount = 0;
    let execCount = 0;
    let agentCount = 0;
    let reasoningCount = 0;
    let latestPlan: LCodePlanStep[] | null = null;
    let activeToolRow: ToolCallRow | null = null;
    let lastToolRow: ToolCallRow | null = null;
    let latestReasoningHeadline: string | null = null;

    let exploreRunning = false;
    let editRunning = false;
    let execRunning = false;
    let agentRunning = false;
    const phaseOrder: Array<"explore" | "edit" | "exec" | "agent"> = [];
    const markPhase = (p: "explore" | "edit" | "exec" | "agent") => {
        if (!phaseOrder.includes(p)) phaseOrder.push(p);
    };

    for (const row of rows) {
        if (row.kind === "reasoning") {
            if (row.text.trim().length > 0) {
                reasoningCount += 1;
                const headline = extractCleanReasoningHeadline(row.text);
                if (headline) latestReasoningHeadline = headline;
            }
            continue;
        }
        if (row.kind === "subagent") {
            totalSteps += 1;
            agentCount += 1;
            markPhase("agent");
            if (row.status === "running") {
                agentRunning = true;
            } else {
                completedSteps += 1;
            }
            continue;
        }
        if (row.kind !== "toolCall") continue;

        const legacy = toolCallRowToLegacyNode(row).toolCall;
        const plan =
            extractPlanStepsFromToolOutput({
                title: legacy.title,
                kind: legacy.kind,
                output: legacy.output,
            }) ??
            extractPlanStepsFromToolInput({
                title: legacy.title,
                kind: legacy.kind,
                input: legacy.input,
            });
        if (plan && plan.length > 0) {
            latestPlan = plan;
            continue;
        }

        totalSteps += 1;
        lastToolRow = row;
        const rowRunning =
            row.status === "running" ||
            row.status === "inputStreaming" ||
            row.status === "pendingApproval";
        if (rowRunning) {
            activeToolRow = row;
        } else {
            completedSteps += 1;
        }

        const identity = resolveToolCallIdentity(legacy);
        if (
            row.toolName === "Agent" ||
            row.toolName === "Task" ||
            row.toolName === "subagent" ||
            row.cuaApp !== undefined
        ) {
            agentCount += 1;
            markPhase("agent");
            if (rowRunning) agentRunning = true;
        } else if (identity.family === "file-write") {
            editCount += 1;
            markPhase("edit");
            if (rowRunning) editRunning = true;
        } else if (isExecuteToolCall({ kind: legacy.kind, input: legacy.input })) {
            execCount += 1;
            markPhase("exec");
            if (rowRunning) execRunning = true;
        } else {
            exploreCount += 1;
            markPhase("explore");
            if (rowRunning) exploreRunning = true;
        }
    }

    let focusText: string | null = null;
    if (isRunning) {
        if (activeToolRow) {
            focusText = describeToolFocus(activeToolRow, isZh);
        } else if (latestReasoningHeadline) {
            focusText = latestReasoningHeadline;
        } else if (lastToolRow) {
            focusText = describeToolFocus(lastToolRow, isZh);
        }
    }

    const milestones: SynthesizedMilestone[] = [];
    for (const phase of phaseOrder) {
        if (phase === "explore" && exploreCount > 0) {
            milestones.push({
                id: "phase-explore",
                title: isZh
                    ? `检索与分析项目文件 (${exploreCount})`
                    : `Inspect project files (${exploreCount})`,
                status: exploreRunning ? "in_progress" : "completed",
            });
        } else if (phase === "edit" && editCount > 0) {
            milestones.push({
                id: "phase-edit",
                title: isZh
                    ? `修改与写入代码文件 (${editCount})`
                    : `Update source files (${editCount})`,
                status: editRunning ? "in_progress" : "completed",
            });
        } else if (phase === "exec" && execCount > 0) {
            milestones.push({
                id: "phase-exec",
                title: isZh
                    ? `执行终端命令与构建验证 (${execCount})`
                    : `Run commands & verify (${execCount})`,
                status: execRunning ? "in_progress" : "completed",
            });
        } else if (phase === "agent" && agentCount > 0) {
            milestones.push({
                id: "phase-agent",
                title: isZh
                    ? `协同子代理 / 自动化操作 (${agentCount})`
                    : `Delegate subagent tasks (${agentCount})`,
                status: agentRunning ? "in_progress" : "completed",
            });
        }
    }

    return {
        totalSteps,
        completedSteps,
        exploreCount,
        editCount,
        execCount,
        agentCount,
        reasoningCount,
        focusText,
        planSteps: latestPlan,
        milestones,
    };
}

export const AntigravityExecutionCard = memo(function AntigravityExecutionCard({
    segment,
    open,
    localeOverride,
    isShareReadonly = false,
}: {
    segment: ConversationTurnWorkSegment;
    open: boolean;
    localeOverride?: Locale;
    isShareReadonly?: boolean;
}) {
    const { intl, locale: ctxLocale } = useLCodeIntl();
    const locale = localeOverride ?? ctxLocale;
    const isZh = locale === "zh-CN";
    const state = segment.workStatus?.state ?? "completed";
    const isRunning = state === "running";
    const isInterrupted = state === "interrupted";

    const [fallbackStartMs] = useState(() => Date.now() - (segment.workStatus?.durationMs ?? 0));
    const anchorStartMs = segment.workStatus?.startedAt ?? fallbackStartMs;
    const [liveTickMs, setLiveTickMs] = useState(() => Date.now());

    useEffect(() => {
        if (!isRunning) return;
        setLiveTickMs(Date.now());
        const timer = window.setInterval(() => {
            setLiveTickMs(Date.now());
        }, 250);
        return () => window.clearInterval(timer);
    }, [isRunning]);

    const effectiveDurationMs = isRunning
        ? Math.max(segment.workStatus?.durationMs ?? 0, liveTickMs - anchorStartMs)
        : segment.workStatus?.durationMs;

    const durationLabel = formatConversationWorkDuration(effectiveDurationMs, intl, locale);

    const summary = useMemo(
        () => summarizeSegmentExecution(segment.assistantHistoryRows, isRunning, isZh),
        [isRunning, isZh, segment.assistantHistoryRows],
    );

    const titleText = useMemo(() => {
        if (isInterrupted) {
            return isZh ? "执行已停止" : "Execution stopped";
        }
        if (isRunning) {
            return summary.totalSteps > 0
                ? isZh
                    ? "正在执行项目任务"
                    : "Executing project task"
                : isZh
                  ? "正在分析与规划"
                  : "Analyzing task";
        }
        return summary.totalSteps > 0
            ? isZh
                ? "已完成项目执行"
                : "Project execution complete"
            : isZh
              ? "已完成分析处理"
              : "Analysis complete";
    }, [isInterrupted, isRunning, isZh, summary.totalSteps]);

    const statBadges = useMemo(() => {
        const badges: string[] = [];
        if (summary.totalSteps > 0) {
            badges.push(
                isRunning
                    ? isZh
                        ? `已执行 ${summary.completedSteps}/${summary.totalSteps} 步`
                        : `${summary.completedSteps}/${summary.totalSteps} steps`
                    : isZh
                      ? `共 ${summary.totalSteps} 步`
                      : `${summary.totalSteps} steps`,
            );
        }
        if (summary.exploreCount > 0) {
            badges.push(isZh ? `检索 ${summary.exploreCount}` : `Read ${summary.exploreCount}`);
        }
        if (summary.editCount > 0) {
            badges.push(isZh ? `修改 ${summary.editCount}` : `Edit ${summary.editCount}`);
        }
        if (summary.execCount > 0) {
            badges.push(isZh ? `终端 ${summary.execCount}` : `Cmd ${summary.execCount}`);
        }
        if (summary.agentCount > 0) {
            badges.push(isZh ? `协同 ${summary.agentCount}` : `Agent ${summary.agentCount}`);
        }
        return badges;
    }, [isRunning, isZh, summary]);

    const checklistItems = useMemo(() => {
        if (summary.planSteps && summary.planSteps.length > 0) {
            return summary.planSteps.slice(0, 8).map((s) => ({
                id: s.id,
                title: s.title,
                status: s.status,
            }));
        }
        if (summary.totalSteps >= 2 && summary.milestones.length > 0) {
            return summary.milestones;
        }
        return [];
    }, [summary.milestones, summary.planSteps, summary.totalSteps]);

    return (
        <div className="w-full">
            <div
                className={cn(
                    "w-full rounded-xl border transition-colors",
                    isRunning
                        ? "border-emerald-500/35 bg-[var(--color-surface)]/80"
                        : "border-[var(--color-border)]/70 bg-[var(--color-surface)]/45 hover:border-[var(--color-border-hover)]",
                )}
            >
                <CollapsibleTrigger asChild>
                    <button
                        type="button"
                        {...(isShareReadonly
                            ? { "data-conversation-share-history-trigger": "true" }
                            : { "data-testid": testId(TID_CHAT_ASSISTANT_HISTORY_TRIGGER, segment.key) })}
                        data-history-open={String(open)}
                        className="group/history-message flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-input-border-focused)] rounded-xl"
                    >
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                            {isRunning ? (
                                <Loader2Icon
                                    aria-hidden="true"
                                    className="size-4 shrink-0 animate-spin text-emerald-500"
                                />
                            ) : isInterrupted ? (
                                <OctagonAlertIcon
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-amber-500"
                                />
                            ) : (
                                <CheckCircle2Icon
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-emerald-500"
                                />
                            )}
                            <span className="shrink-0 text-ui-base font-medium text-foreground">
                                {titleText}
                            </span>
                            {statBadges.length > 0 ? (
                                <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5 text-ui-sm text-foreground-subtle">
                                    {statBadges.map((b, idx) => (
                                        <span
                                            key={idx}
                                            className="rounded-md bg-[var(--color-background)]/70 px-1.5 py-0.5 text-ui-xs text-foreground-subtle border border-[var(--color-border)]/40"
                                        >
                                            {b}
                                        </span>
                                    ))}
                                </span>
                            ) : null}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                            {durationLabel ? (
                                <span
                                    className={cn(
                                        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-ui-xs tabular-nums",
                                        isRunning
                                            ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                                            : "bg-[var(--color-background)]/80 text-foreground-subtle border border-[var(--color-border)]/60",
                                    )}
                                >
                                    <ClockIcon aria-hidden="true" className="size-3 shrink-0" />
                                    <span>
                                        {isRunning
                                            ? isZh
                                                ? `用时 ${durationLabel}`
                                                : durationLabel
                                            : isZh
                                              ? `总用时 ${durationLabel}`
                                              : `Took ${durationLabel}`}
                                    </span>
                                </span>
                            ) : null}
                            <ChevronRightIcon
                                aria-hidden="true"
                                className={cn(
                                    "size-4 shrink-0 text-foreground-subtlest transition-transform duration-150",
                                    open ? "rotate-90" : "rotate-0",
                                )}
                            />
                        </div>
                    </button>
                </CollapsibleTrigger>

                {summary.focusText ? (
                    <div className="flex items-center gap-2 border-t border-[var(--color-border)]/40 px-3.5 py-1.5 text-ui-sm text-foreground-subtle">
                        <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500" />
                        <span className="min-w-0 truncate">{summary.focusText}</span>
                    </div>
                ) : null}

                {!open && checklistItems.length > 0 ? (
                    <div className="grid gap-1 border-t border-[var(--color-border)]/40 px-3.5 py-2">
                        {checklistItems.map((step) => (
                            <div key={step.id} className="flex min-w-0 items-center gap-2 text-ui-sm">
                                {step.status === "completed" ? (
                                    <CheckCircle2Icon
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0 text-emerald-500/90"
                                    />
                                ) : step.status === "in_progress" ? (
                                    <Loader2Icon
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0 animate-spin text-emerald-400"
                                    />
                                ) : (
                                    <CircleIcon
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0 text-foreground-subtlest"
                                    />
                                )}
                                <span
                                    className={cn(
                                        "min-w-0 truncate",
                                        step.status === "in_progress"
                                            ? "font-medium text-foreground"
                                            : step.status === "completed"
                                              ? "text-foreground-subtle"
                                              : "text-foreground-subtlest",
                                    )}
                                >
                                    {step.title}
                                </span>
                            </div>
                        ))}
                    </div>
                ) : null}
            </div>
        </div>
    );
});

export const MergedReasoningDrawer = memo(function MergedReasoningDrawer({
    rows,
    defaultOpen = false,
}: {
    rows: readonly AssistantWorkRow[];
    defaultOpen?: boolean;
}) {
    const { locale } = useLCodeIntl();
    const isZh = locale === "zh-CN";
    const reasoningTexts = useMemo(
        () =>
            rows
                .filter((r): r is ReasoningRow => r.kind === "reasoning" && r.text.trim().length > 0)
                .map((r) => r.text.trim()),
        [rows],
    );
    const [open, setOpen] = useState(defaultOpen);

    if (reasoningTexts.length === 0) {
        return null;
    }

    const mergedText = reasoningTexts.join("\n\n---\n\n");

    if (defaultOpen) {
        return (
            <div className="rounded-xl border border-[var(--color-border)]/50 bg-[var(--color-surface)]/40 px-3.5 py-2.5 text-ui-sm whitespace-pre-wrap break-words text-foreground-subtle">
                {mergedText}
            </div>
        );
    }

    return (
        <Collapsible open={open} onOpenChange={setOpen} className="w-full">
            <CollapsibleTrigger asChild>
                <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-ui-xs text-foreground-subtlest hover:bg-[var(--color-surface)] hover:text-foreground-subtle transition-colors"
                >
                    <BrainIcon aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>
                        {isZh
                            ? `查看内部推理摘要（已合并 ${reasoningTexts.length} 段）`
                            : `View merged reasoning (${reasoningTexts.length})`}
                    </span>
                    <ChevronRightIcon
                        aria-hidden="true"
                        className={cn("size-3.5 shrink-0 transition-transform", open ? "rotate-90" : "rotate-0")}
                    />
                </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <div className="mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-[var(--color-border)]/50 bg-[var(--color-surface)]/40 px-3.5 py-2.5 text-ui-sm whitespace-pre-wrap break-words text-foreground-subtle">
                    {mergedText}
                </div>
            </CollapsibleContent>
        </Collapsible>
    );
});
