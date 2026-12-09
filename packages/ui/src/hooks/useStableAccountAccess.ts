import { useRef } from "react";
import type { LCodeAccountAccess, LCodeProviderAccountAccess } from "@lcode/shared";
type StableAccountAccess = LCodeProviderAccountAccess | LCodeAccountAccess;
export function useStableAccountAccess(accountAccess: StableAccountAccess | null | undefined): StableAccountAccess | undefined {
    const normalized = accountAccess ?? undefined;
    const key = JSON.stringify(accountAccess ?? null);
    const stable = useRef({ key, value: normalized });
    if (stable.current.key !== key) {
        stable.current = { key, value: normalized };
    }
    return stable.current.value;
}
