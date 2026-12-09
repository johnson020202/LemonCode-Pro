import type { ConversationTurnRenderUnit } from "@/v4/conversationTurnRenderUnits.js";
interface ConversationTimelineLiveTailSplit {
    virtualizedUnits: readonly ConversationTurnRenderUnit[];
    liveUnit: ConversationTurnRenderUnit | null;
    liveUnitIndex: number | null;
}
export function splitConversationTimelineLiveTail(units: readonly ConversationTurnRenderUnit[]): ConversationTimelineLiveTailSplit {
    const liveUnitIndex = units.length - 1;
    const liveUnit = units[liveUnitIndex];
    if (!liveUnit?.isRunning) {
        return { virtualizedUnits: units, liveUnit: null, liveUnitIndex: null };
    }
    return { virtualizedUnits: units.slice(0, liveUnitIndex), liveUnit, liveUnitIndex, };
}
