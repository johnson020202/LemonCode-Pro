import { createContext, useContext, useCallback, type ReactNode } from "react";
import type { IPlatformService, RemoteTarget } from "@lcode/shared";
const PlatformContext = createContext<IPlatformService | null>(null);
export function PlatformProvider({ platform, children, }: { platform: IPlatformService; children: ReactNode; }) {
    return <PlatformContext.Provider value={platform}>{children}</PlatformContext.Provider>;
}
export function usePlatform(): IPlatformService {
    const ctx = useOptionalPlatform();
    if (!ctx) {
        throw new Error("usePlatform \u5FC5\u987B\u5728 PlatformProvider \u5185\u4F7F\u7528");
    }
    return ctx;
}
export function useOptionalPlatform(): IPlatformService | null {
    const ctx = useContext(PlatformContext);
    return ctx;
}
export function useSelectDirectory() {
    const platform = usePlatform();
    return useCallback(() => platform.selectDirectory(), [platform]);
}
export function useConnectRemote() {
    const platform = usePlatform();
    return useCallback(async (options: RemoteTarget, requestId?: string) => {
        const result = await platform.connectRemote(options, requestId);
        if (!result.success) {
            throw new Error(result.error || "Connection failed");
        }
    }, [platform]);
}
