import { useCallback } from "react";
import { usePlatform } from "@/hooks/usePlatform.js";
import { logger } from "@/logger.js";
export function useCancelPendingRemoteConnection() {
    const platform = usePlatform();
    return useCallback(async (requestId?: string) => {
        try {
            await (platform.cancelPendingRemoteConnection?.(requestId) ?? Promise.resolve());
        }
        catch (sessionError) {
            logger.warn("[SSHDialog] \u53D6\u6D88\u8FDB\u884C\u4E2D\u7684\u8FDC\u7A0B\u8FDE\u63A5\u5931\u8D25:", sessionError);
        }
    }, [platform]);
}
