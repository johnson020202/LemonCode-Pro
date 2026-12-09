import { createContext, useCallback, useContext, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useStore } from "zustand";
import type { IBroadcastService } from "@lcode/services";
import { createLCodeStore, type LCodeStore, type LCodeState } from "./index.js";
const StoreContext = createContext<LCodeStore | null>(null);
export function StoreProvider({ broadcastService, initialIsRestoringOAuthSession = false, children, }: { broadcastService: IBroadcastService; initialIsRestoringOAuthSession?: boolean; children: ReactNode; }) {
    const storeRef = useRef<LCodeStore | null>(null);
    if (!storeRef.current) {
        storeRef.current = createLCodeStore(broadcastService, { initialIsRestoringOAuthSession, });
    }
    return <StoreContext.Provider value={storeRef.current}>{children}</StoreContext.Provider>;
}
export function useLCodeStore<T>(selector: (state: LCodeState) => T): T {
    const store = useContext(StoreContext);
    if (!store) {
        throw new Error("useLCodeStore \u5FC5\u987B\u5728 StoreProvider \u5185\u4F7F\u7528");
    }
    return useStore(store, selector);
}
export function useLCodeStoreWithDefault<T>(selector: (state: LCodeState) => T, defaultValue: T): T {
    const store = useContext(StoreContext);
    const subscribe = useCallback((onStoreChange: () => void) => (store ? store.subscribe(onStoreChange) : () => { }), [store]);
    const getSnapshot = () => (store ? selector(store.getState()) : defaultValue);
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
