import type { LCodeAutomation, LCodeAutomationCreateParams, LCodeAutomationRun, LCodeAutomationScheduleRule, LCodeAutomationUpdateParams } from "@lcode/shared";
import { resolveWorkspaceKey } from "@lcode/shared";
import { AutomationRepo } from "#src/session/automationRepo.js";
import { assertValidAutomationIntervalCarrier, forceIntervalCarrierRecurring } from "#src/session/automationIntervalCarrier.js";
export { InvalidAutomationIntervalCarrierError } from "#src/session/automationIntervalCarrier.js";
import { buildIntervalScheduleRule, buildRelativeDelaySchedule, computeInitialAutomationNextRunAt, computeAutomationNextRunAt, inferMinuteIntervalScheduleRule, isValidCronExpr, scheduleRuleDefinition } from "#src/session/automationCron.js";
interface AutomationWorkspaceScope { workspacePath: string; workspaceIdentity?: string; }
function resolveScopeKey(scope?: AutomationWorkspaceScope): string | undefined {
    if (!scope?.workspacePath)
        return undefined;
    return resolveWorkspaceKey({ workspacePath: scope.workspacePath, workspaceIdentity: scope.workspaceIdentity, });
}
export class InvalidCronExprError extends Error {
    constructor(cronExpr: string) {
        super(`非法的 cron 表达式：${cronExpr}`);
        this.name = "InvalidCronExprError";
    }
}
class InvalidAutomationMaxRunsUpdateError extends Error {
    constructor(message = "\u6E05\u7A7A maxRuns \u65F6\u5FC5\u987B\u5728\u540C\u4E00\u6B21\u66F4\u65B0\u4E2D\u8BBE\u7F6E recurring=true") {
        super(message);
        this.name = "InvalidAutomationMaxRunsUpdateError";
    }
}
class InvalidAutomationScheduleRuleError extends Error {
    constructor(message: string) {
        super(`非法的定时任务调度规则：${message}`);
        this.name = "InvalidAutomationScheduleRuleError";
    }
}
class InvalidAutomationRelativeDelayError extends Error {
    constructor(message: string) {
        super(`非法的相对时间定时任务：${message}`);
        this.name = "InvalidAutomationRelativeDelayError";
    }
}
const MAX_MONTHLY_AUTOMATION_SCHEDULE_INTERVAL = 1200;
const AUTOMATION_SCHEDULE_RULE_UNITS = new Set([ "minute", "hourly", "daily", "weekly", "monthly", "yearly", ]);
function hasOnlyIntegersInRange(values: number[] | undefined, min: number, max: number): boolean {
    return Boolean(values?.length &&
        values.every((value) => Number.isInteger(value) && value >= min && value <= max));
}
function assertValidAutomationScheduleRule(rule: LCodeAutomationScheduleRule): void {
    if (!AUTOMATION_SCHEDULE_RULE_UNITS.has(rule.unit)) {
        throw new InvalidAutomationScheduleRuleError("unit \u4E0D\u53D7\u652F\u6301");
    }
    if (!Number.isInteger(rule.interval) || rule.interval < 1) {
        throw new InvalidAutomationScheduleRuleError("interval \u5FC5\u987B\u662F\u6B63\u6574\u6570");
    }
    if (rule.unit === "monthly" && rule.interval > MAX_MONTHLY_AUTOMATION_SCHEDULE_INTERVAL) {
        throw new InvalidAutomationScheduleRuleError(`monthly interval 不能超过 ${MAX_MONTHLY_AUTOMATION_SCHEDULE_INTERVAL}`);
    }
    if (!Number.isInteger(rule.hour) || rule.hour < 0 || rule.hour > 23) {
        throw new InvalidAutomationScheduleRuleError("hour \u5FC5\u987B\u662F 0-23 \u7684\u6574\u6570");
    }
    if (!Number.isInteger(rule.minute) || rule.minute < 0 || rule.minute > 59) {
        throw new InvalidAutomationScheduleRuleError("minute \u5FC5\u987B\u662F 0-59 \u7684\u6574\u6570");
    }
    if (rule.monthlyMode !== undefined &&
        rule.monthlyMode !== "date" &&
        rule.monthlyMode !== "weekday") {
        throw new InvalidAutomationScheduleRuleError("monthlyMode \u4E0D\u53D7\u652F\u6301");
    }
    if (rule.weekdays && !hasOnlyIntegersInRange(rule.weekdays, 0, 6)) {
        throw new InvalidAutomationScheduleRuleError("weekdays \u5FC5\u987B\u662F 0-6 \u7684\u975E\u7A7A\u6574\u6570\u6570\u7EC4");
    }
    if (rule.unit === "weekly" && !hasOnlyIntegersInRange(rule.weekdays, 0, 6)) {
        throw new InvalidAutomationScheduleRuleError("weekly \u89C4\u5219\u5FC5\u987B\u5305\u542B\u6709\u6548\u7684 weekdays");
    }
    if (rule.unit === "monthly") {
        if (rule.monthlyMode === "weekday" && !hasOnlyIntegersInRange(rule.weekdays, 0, 6)) {
            throw new InvalidAutomationScheduleRuleError("monthly weekday \u89C4\u5219\u5FC5\u987B\u5305\u542B\u6709\u6548\u7684 weekdays");
        }
        if (rule.monthlyMode !== "weekday" && !hasOnlyIntegersInRange(rule.monthDays, 1, 31)) {
            throw new InvalidAutomationScheduleRuleError("monthly date \u89C4\u5219\u5FC5\u987B\u5305\u542B\u6709\u6548\u7684 monthDays");
        }
    }
    if (rule.months && !hasOnlyIntegersInRange(rule.months, 1, 12)) {
        throw new InvalidAutomationScheduleRuleError("months \u5FC5\u987B\u662F 1-12 \u7684\u975E\u7A7A\u6574\u6570\u6570\u7EC4");
    }
    if (rule.monthDays && !hasOnlyIntegersInRange(rule.monthDays, 1, 31)) {
        throw new InvalidAutomationScheduleRuleError("monthDays \u5FC5\u987B\u662F 1-31 \u7684\u975E\u7A7A\u6574\u6570\u6570\u7EC4");
    }
}
export class AutomationService {
    constructor(private readonly repo: AutomationRepo = new AutomationRepo()) { }
    async create(params: LCodeAutomationCreateParams): Promise<LCodeAutomation> {
        const createdAt = Date.now();
        const relativeDelayMinutes = params.relativeDelayMinutes;
        if (relativeDelayMinutes !== undefined &&
            (!Number.isInteger(relativeDelayMinutes) ||
                relativeDelayMinutes < 1 ||
                relativeDelayMinutes > 525600)) {
            throw new InvalidAutomationRelativeDelayError("delayMinutes \u5FC5\u987B\u662F 1-525600 \u7684\u6574\u6570");
        }
        if (relativeDelayMinutes !== undefined && params.recurring) {
            throw new InvalidAutomationRelativeDelayError("\u76F8\u5BF9\u5EF6\u8FDF\u4EFB\u52A1\u5FC5\u987B\u8BBE\u7F6E recurring=false");
        }
        if (relativeDelayMinutes !== undefined && params.maxRuns !== undefined) {
            throw new InvalidAutomationRelativeDelayError("\u76F8\u5BF9\u5EF6\u8FDF\u4EFB\u52A1\u56FA\u5B9A\u53EA\u8FD0\u884C\u4E00\u6B21\uFF0C\u4E0D\u80FD\u8BBE\u7F6E maxRuns");
        }
        if (relativeDelayMinutes !== undefined && params.scheduleRule) {
            throw new InvalidAutomationRelativeDelayError("\u4E0D\u80FD\u540C\u65F6\u63D0\u4EA4 delayMinutes \u548C scheduleRule");
        }
        const intervalUnit = params.intervalUnit;
        const interval = params.interval;
        assertValidAutomationIntervalCarrier({
            intervalUnit,
            interval,
            scheduleRule: params.scheduleRule,
            relativeDelayMinutes,
            recurring: params.recurring,
            maxRuns: params.maxRuns,
        });
        const { relativeDelayMinutes: _relativeDelayMinutes, intervalUnit: _intervalUnit, interval: _interval, ...persistedParams } = params;
        const relativeNormalizedParams = relativeDelayMinutes === undefined
            ? persistedParams
            : {
                ...persistedParams,
                ...buildRelativeDelaySchedule(relativeDelayMinutes, createdAt),
                recurring: false,
            };
        const normalizedParams = intervalUnit !== undefined && interval !== undefined
            ? {
                ...relativeNormalizedParams,
                recurring: true,
                maxRuns: undefined,
                scheduleRule: buildIntervalScheduleRule(intervalUnit, interval, relativeNormalizedParams.cronExpr, createdAt),
            }
            : relativeNormalizedParams;
        if (!isValidCronExpr(normalizedParams.cronExpr)) {
            throw new InvalidCronExprError(normalizedParams.cronExpr);
        }
        if (normalizedParams.scheduleRule) {
            assertValidAutomationScheduleRule(normalizedParams.scheduleRule);
        }
        const scheduleRule = normalizedParams.scheduleRule
            ? { ...normalizedParams.scheduleRule, anchorAt: createdAt }
            : inferMinuteIntervalScheduleRule(normalizedParams.cronExpr, createdAt);
        const createParams = scheduleRule ? { ...normalizedParams, scheduleRule } : normalizedParams;
        const nextRunAt = computeInitialAutomationNextRunAt(createParams, createdAt);
        const endedBeforeFirstRun = createParams.endAt !== undefined && (nextRunAt ?? Infinity) > createParams.endAt;
        return this.repo.create(createParams, {
            nextRunAt: endedBeforeFirstRun ? null : nextRunAt,
            ...(endedBeforeFirstRun ? { lifecycleStatus: "completed" as const } : {}),
        });
    }
    async list(scope?: { workspacePath?: string; workspaceIdentity?: string; }): Promise<LCodeAutomation[]> {
        return this.repo.list(scope);
    }
    async hasTaskBinding(scope: { workspacePath: string; workspaceIdentity?: string; targetTaskId: string; }): Promise<boolean> {
        return this.repo.hasTaskBinding(scope);
    }
    async get(automationId: string, scope?: AutomationWorkspaceScope): Promise<LCodeAutomation | null> {
        return this.repo.get(automationId, resolveScopeKey(scope));
    }
    async update(automationId: string, params: LCodeAutomationUpdateParams, scope?: AutomationWorkspaceScope): Promise<LCodeAutomation | null> {
        const workspaceKey = resolveScopeKey(scope);
        const existing = await this.repo.get(automationId, workspaceKey);
        if (!existing)
            return null;
        if (params.scheduleRule)
            assertValidAutomationScheduleRule(params.scheduleRule);
        const { intervalUnit, interval, scheduleRule: directScheduleRule, ...restParams } = params;
        const hasDirectScheduleRule = directScheduleRule !== undefined;
        assertValidAutomationIntervalCarrier({
            intervalUnit,
            interval,
            scheduleRule: hasDirectScheduleRule ? directScheduleRule : undefined,
            recurring: restParams.recurring,
            maxRuns: restParams.maxRuns,
        });
        const hasIntervalCarrier = intervalUnit !== undefined && interval !== undefined;
        if (!hasIntervalCarrier && restParams.maxRuns === null && restParams.recurring !== true) {
            throw new InvalidAutomationMaxRunsUpdateError();
        }
        const nextRecurring = hasIntervalCarrier ? true : (restParams.recurring ?? existing.recurring);
        if (nextRecurring && typeof restParams.maxRuns === "number") {
            throw new InvalidAutomationMaxRunsUpdateError("\u65E0\u9650\u5FAA\u73AF\u4EFB\u52A1\u4E0D\u80FD\u8BBE\u7F6E\u6709\u9650\u6B21\u6570 maxRuns");
        }
        const normalizedParams: LCodeAutomationUpdateParams = hasIntervalCarrier
            ? forceIntervalCarrierRecurring(restParams)
            : nextRecurring &&
                restParams.maxRuns === undefined &&
                (restParams.recurring === true || existing.maxRuns !== undefined)
                ? { ...restParams, maxRuns: null }
                : restParams;
        const options: { nextRunAt?: number | null; lifecycleStatus?: LCodeAutomation["lifecycleStatus"]; resetRetry?: boolean; } = {};
        const cronChanged = normalizedParams.cronExpr !== undefined && normalizedParams.cronExpr !== existing.cronExpr;
        if (normalizedParams.cronExpr !== undefined && !isValidCronExpr(normalizedParams.cronExpr)) {
            throw new InvalidCronExprError(normalizedParams.cronExpr);
        }
        const updatedAt = Date.now();
        const effectiveCron = normalizedParams.cronExpr ?? existing.cronExpr;
        const carrierScheduleRule = hasIntervalCarrier
            ? buildIntervalScheduleRule(intervalUnit, interval, effectiveCron, updatedAt)
            : undefined;
        const effectiveDirectScheduleRule = hasDirectScheduleRule
            ? directScheduleRule
            : carrierScheduleRule;
        const normalizedWithSchedule: LCodeAutomationUpdateParams = effectiveDirectScheduleRule !== undefined
            ? { ...normalizedParams, scheduleRule: effectiveDirectScheduleRule }
            : normalizedParams;
        if (effectiveDirectScheduleRule) {
            assertValidAutomationScheduleRule(effectiveDirectScheduleRule);
        }
        const explicitScheduleRule = effectiveDirectScheduleRule
            ? {
                ...effectiveDirectScheduleRule,
                anchorAt: existing.scheduleRule &&
                    scheduleRuleDefinition(existing.scheduleRule) ===
                        scheduleRuleDefinition(effectiveDirectScheduleRule)
                    ? existing.scheduleRule.anchorAt
                    : updatedAt,
            }
            : effectiveDirectScheduleRule;
        const inferredScheduleRule = cronChanged && effectiveDirectScheduleRule === undefined
            ? inferMinuteIntervalScheduleRule(effectiveCron, updatedAt)
            : undefined;
        const effectiveScheduleRule = effectiveDirectScheduleRule === undefined
            ? cronChanged
                ? inferredScheduleRule
                : existing.scheduleRule
            : (explicitScheduleRule ?? undefined);
        const updateParams = cronChanged && effectiveDirectScheduleRule === undefined
            ? { ...normalizedWithSchedule, scheduleRule: inferredScheduleRule ?? null }
            : effectiveDirectScheduleRule === undefined
                ? normalizedWithSchedule
                : { ...normalizedWithSchedule, scheduleRule: explicitScheduleRule ?? null };
        if (cronChanged ||
            normalizedParams.endAt !== undefined ||
            effectiveDirectScheduleRule !== undefined) {
            options.nextRunAt = computeAutomationNextRunAt({ cronExpr: effectiveCron, scheduleRule: effectiveScheduleRule, }, updatedAt);
            options.resetRetry = true;
        }
        const effectiveEndAt = normalizedParams.endAt === undefined ? existing.endAt : (normalizedParams.endAt ?? undefined);
        if (effectiveEndAt !== undefined &&
            (options.nextRunAt ?? existing.nextRunAt ?? Infinity) > effectiveEndAt) {
            options.nextRunAt = null;
            options.lifecycleStatus = "completed";
        }
        else if (normalizedParams.endAt !== undefined &&
            (existing.lifecycleStatus === "completed" || existing.lifecycleStatus === "failed")) {
            options.lifecycleStatus = "active";
        }
        if (normalizedParams.recurring !== undefined || normalizedParams.maxRuns !== undefined) {
            const nextMaxRuns = normalizedParams.maxRuns === undefined
                ? existing.maxRuns
                : (normalizedParams.maxRuns ?? undefined);
            const scheduledRunCount = await this.repo.getScheduledRunCount(automationId, workspaceKey);
            if (scheduledRunCount === null)
                return null;
            const reachedMax = !nextRecurring && scheduledRunCount >= (nextMaxRuns ?? 1);
            if (reachedMax) {
                options.lifecycleStatus = "completed";
            }
            else if (existing.lifecycleStatus === "completed" ||
                existing.lifecycleStatus === "failed") {
                options.lifecycleStatus = "active";
                if (options.nextRunAt === undefined) {
                    options.nextRunAt = computeAutomationNextRunAt({ cronExpr: effectiveCron, scheduleRule: effectiveScheduleRule, }, updatedAt);
                }
            }
        }
        return this.repo.update(automationId, updateParams, options, workspaceKey);
    }
    async delete(automationId: string, scope?: AutomationWorkspaceScope): Promise<boolean> {
        return this.repo.delete(automationId, resolveScopeKey(scope));
    }
    async setEnabled(automationId: string, enabled: boolean, scope?: AutomationWorkspaceScope): Promise<void> {
        return this.repo.setEnabled(automationId, enabled, resolveScopeKey(scope));
    }
    async restart(automationId: string, scope?: AutomationWorkspaceScope): Promise<void> {
        const workspaceKey = resolveScopeKey(scope);
        const existing = await this.repo.get(automationId, workspaceKey);
        if (!existing)
            return;
        if (existing.lifecycleStatus !== "failed")
            return;
        const nextRunAt = computeAutomationNextRunAt(existing);
        return this.repo.restart(automationId, { nextRunAt }, workspaceKey);
    }
    async runNow(automationId: string, scope?: AutomationWorkspaceScope): Promise<{ automation: LCodeAutomation; run: LCodeAutomationRun; } | null> {
        const workspaceKey = resolveScopeKey(scope);
        const existing = await this.repo.get(automationId, workspaceKey);
        if (!existing)
            return null;
        return this.repo.runNow(automationId, { now: Date.now() }, workspaceKey);
    }
    async listRuns(automationId: string, scope?: AutomationWorkspaceScope): Promise<LCodeAutomationRun[]> {
        return this.repo.listRuns(automationId, resolveScopeKey(scope));
    }
    async deleteRun(runId: string, scope?: AutomationWorkspaceScope): Promise<void> {
        return this.repo.deleteRun(runId, resolveScopeKey(scope));
    }
}
