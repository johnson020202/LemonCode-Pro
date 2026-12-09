import type { GoalStatus } from "@lcode/contracts";
export function shouldAutoDrainV4QueueHead(input: { autoDrain: boolean; dispatchState: "queued" | "reserved" | "promoting"; sessionBusy: boolean; targetStatus: GoalStatus | null; }): boolean {
    return (input.autoDrain &&
        input.dispatchState === "queued" &&
        !input.sessionBusy &&
        (input.targetStatus === null || input.targetStatus === "complete"));
}
