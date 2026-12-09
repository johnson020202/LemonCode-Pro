import { useCallback, useMemo, useSyncExternalStore } from "react";
const NARROW_WEB_QUERY = "(width < 768px)";
const getServerSnapshot = () => false;
export function useNarrowWebLayout(isDesktop: boolean): boolean {
    const media = useMemo(() => !isDesktop && typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia(NARROW_WEB_QUERY)
        : null, [isDesktop]);
    const subscribe = useCallback((onChange: () => void) => {
        media?.addEventListener("change", onChange);
        return () => media?.removeEventListener("change", onChange);
    }, [media]);
    const getSnapshot = useCallback(() => media?.matches ?? false, [media]);
    return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
