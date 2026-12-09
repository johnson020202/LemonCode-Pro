import { type LCodeSessionGoalStats } from "@lcode/shared";
import { type MessageWithParts, type SessionGoal, type SessionProjection } from "@lcode/contracts";
import { getGoalActiveIterationCount, getTargetGoalVerificationTimeline, getGoalIterationForMessageTime, getGoalIterationStartedAt } from "./session-goal-timeline.js";
import { compareMessagesByCreatedTime } from "./session-mapper-values.js";
interface GoalIterationBucket {
    goalIteration: number;
    id: string;
    messageIds: Set<string>;
    startedAt?: number;
    targetId?: string;
    toolCallCount: number;
    tokensUsed: number;
    timeUsedSeconds: number;
    updatedAt?: number;
}
export function buildGoalStats(projection: SessionProjection, messages: readonly MessageWithParts[]): LCodeSessionGoalStats | undefined {
    const target = projection.target;
    if (!target) {
        return undefined;
    }
    const goalIterations = collectGoalIterationBuckets(messages, { projection, target, });
    const activeIterationCount = getGoalActiveIterationCount(projection, target);
    const derivedTokensUsed = goalIterations.reduce((sum, iteration) => sum + iteration.tokensUsed, 0);
    const derivedTimeUsedSeconds = goalIterations.reduce((sum, iteration) => sum + iteration.timeUsedSeconds, 0);
    return {
        contextUsed: projection.contextUsed,
        contextWindow: projection.contextWindow,
        iterationCount: activeIterationCount,
        timeUsedSeconds: target.timeUsedSeconds > 0 || target.activeRunStartedAtMs != null
            ? target.timeUsedSeconds
            : derivedTimeUsedSeconds,
        tokenBudget: target.tokenBudget ?? null,
        tokensUsed: target.tokensUsed > 0 ? target.tokensUsed : derivedTokensUsed,
        toolCallCount: goalIterations.reduce((sum, iteration) => sum + iteration.toolCallCount, 0),
    };
}
function collectGoalIterationBuckets(messages: readonly MessageWithParts[], options: { projection: SessionProjection; target?: SessionGoal | null; }): GoalIterationBucket[] {
    const target = options.target ?? null;
    const timeline = getTargetGoalVerificationTimeline(options.projection, target);
    const buckets: GoalIterationBucket[] = [];
    const byIteration = new Map<number, GoalIterationBucket>();
    const sortedMessages = [...messages].sort(compareMessagesByCreatedTime);
    for (const message of sortedMessages) {
        if (message.info.role !== "assistant") {
            continue;
        }
        const goalIteration = getGoalIterationForMessageTime(message.info.time.created, target, timeline);
        if (!goalIteration) {
            continue;
        }
        const bucket = byIteration.get(goalIteration) ??
            createGoalIterationBucket(goalIteration, target, timeline, message.info.time.created);
        if (!byIteration.has(goalIteration)) {
            byIteration.set(goalIteration, bucket);
            buckets.push(bucket);
        }
        const messageId = String(message.info.id);
        bucket.messageIds.add(messageId);
        const completedAt = message.info.time.completed ?? message.info.time.created;
        bucket.toolCallCount += message.parts.filter((part) => part.type === "tool").length;
        bucket.tokensUsed += tokenTotal(message.info.tokens);
        bucket.timeUsedSeconds += Math.max(0, Math.ceil((completedAt - message.info.time.created) / 1000));
        bucket.updatedAt = Math.max(bucket.updatedAt ?? 0, completedAt);
    }
    return buckets;
}
function createGoalIterationBucket(goalIteration: number, target: SessionGoal | null, timeline: readonly SessionProjection["targetCompletionVerificationTimeline"][number][], fallbackStartedAt: number): GoalIterationBucket {
    return {
        goalIteration,
        id: `goal-iteration-${goalIteration}`,
        messageIds: new Set(),
        startedAt: getGoalIterationStartedAt(goalIteration, target, timeline, fallbackStartedAt),
        targetId: target?.targetID,
        toolCallCount: 0,
        tokensUsed: 0,
        timeUsedSeconds: 0,
        updatedAt: fallbackStartedAt,
    };
}
function tokenTotal(tokens: { cache: { read: number; write: number; }; input: number; output: number; reasoning: number; total?: number; }): number {
    return (tokens.total ??
        tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write);
}
