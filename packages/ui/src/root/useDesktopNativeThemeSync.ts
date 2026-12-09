import { useEffect } from "react";
import type { IPlatformService } from "@lcode/shared";
import { logger } from "@/logger.js";
import { resolveTheme, type Theme } from "@/useTheme.js";
export function useDesktopNativeThemeSync({ enabled, isDesktop, platform, theme, }: { enabled: boolean; isDesktop?: boolean; platform: IPlatformService; theme: Theme; }) {
    useEffect(() => {
        if (!enabled || !isDesktop) {
            return;
        }
        let disposed = false;
        const titleBarTheme = theme === "system" ? "system" : resolveTheme(theme);
        platform.setTitleBarTheme(titleBarTheme).catch((error) => {
            if (disposed) {
                return;
            }
            logger.error("[Root] \u540C\u6B65\u6807\u9898\u680F\u4E3B\u9898\u5931\u8D25", { titleBarTheme, error });
        });
        return () => {
            disposed = true;
        };
    }, [enabled, isDesktop, platform, theme]);
}
