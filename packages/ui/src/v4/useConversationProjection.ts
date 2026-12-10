import { useMemo, useSyncExternalStore } from "react";
import type { ConversationSnapshot } from "@lcode/shared/lcode-protocol-v4";
import type { ConversationProjectionStore, ConversationStoreState } from "@/v4/conversationProjectionStore.js";
import type { SessionLease } from "@/v4/sessionDataLayer.js";
const CLOSED_STATE: ConversationStoreState = {
    status: "closed",
    snapshot: null,
    subscriptionId: null,
    lastError: null,
    optimisticCommands: [],
    loadingOlder: false,
    sessionPlans: [],
    planDirectoryRevision: 0,
    plansLoading: false,
    turnNavigatorDirectoryRevision: 0,
};
export function useConversationProjection(
    lease: SessionLease | null,
    fallbackStore?: ConversationProjectionStore | null,
    fallbackSnapshot?: ConversationSnapshot | null,
): ConversationStoreState {
    const store = lease?.store ?? fallbackStore ?? null;
    const rawState = useSyncExternalStore(
        (listener) => store?.subscribe(listener) ?? (() => { }),
        () => store?.getState() ?? CLOSED_STATE,
        () => CLOSED_STATE,
    );
    return useMemo(() => {
        if (rawState.snapshot || !fallbackSnapshot) {
            return rawState;
        }
        return { ...rawState, snapshot: fallbackSnapshot };
    }, [rawState, fallbackSnapshot]);
}
