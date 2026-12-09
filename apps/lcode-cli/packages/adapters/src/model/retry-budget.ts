import { ModelRetryBudget } from "@lcode/contracts";
export const UNBOUNDED_RETRY_MAX_ATTEMPTS = 0;
export function normalizeRetryAttemptOffset(value: number | undefined): number {
    return Number.isSafeInteger(value) && (value ?? -1) >= 0 ? value! : 0;
}
export function isUnboundedRetryBudget(budget: ModelRetryBudget | undefined): boolean {
    return budget === ModelRetryBudget.Unbounded;
}
export function retryBudgetAllows(budget: ModelRetryBudget | undefined, retryBudgetAttempt: number, maxAttempts: number): boolean {
    return isUnboundedRetryBudget(budget) || retryBudgetAttempt < maxAttempts;
}
export function retryAttemptLoopContinues(budget: ModelRetryBudget | undefined, attempt: number, loopMaxAttempts: number): boolean {
    return isUnboundedRetryBudget(budget) || attempt <= loopMaxAttempts;
}
export function retryBudgetMaxAttempts(budget: ModelRetryBudget | undefined, maxAttempts: number): number {
    return isUnboundedRetryBudget(budget) ? UNBOUNDED_RETRY_MAX_ATTEMPTS : maxAttempts;
}
