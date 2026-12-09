import { useCallback, useMemo, useState } from "react";
import type { LCodeInstalledPluginSummary, LCodePluginInfo } from "@lcode/shared";
import type { IPluginManagementService } from "@lcode/services";
import { usePluginManagementStore } from "@/store/pluginManagementStore.js";
interface UsePluginUninstallInput {
    pluginService: IPluginManagementService;
    installedPlugins: LCodeInstalledPluginSummary[];
    plugins: LCodePluginInfo[];
    operationId: string | null;
    onAfterUninstall: () => Promise<void>;
}
interface PluginUninstallController {
    pendingPlugin: LCodePluginInfo | LCodeInstalledPluginSummary | null;
    uninstalling: boolean;
    requestUninstall: (pluginId: string) => void;
    cancelUninstall: () => void;
    confirmUninstall: () => Promise<void>;
}
export function usePluginUninstall({ pluginService, installedPlugins, plugins, operationId, onAfterUninstall, }: UsePluginUninstallInput): PluginUninstallController {
    const uninstallPlugin = usePluginManagementStore((state) => state.uninstallPlugin);
    const [pendingId, setPendingId] = useState<string | null>(null);
    const pendingPlugin = useMemo(() => {
        if (!pendingId)
            return null;
        return (installedPlugins.find((item) => item.id === pendingId) ??
            plugins.find((item) => item.id === pendingId) ??
            null);
    }, [installedPlugins, pendingId, plugins]);
    const uninstalling = pendingId !== null && operationId === `plugin:uninstall:${pendingId}`;
    const requestUninstall = useCallback((pluginId: string) => {
        setPendingId(pluginId);
    }, []);
    const cancelUninstall = useCallback(() => {
        setPendingId(null);
    }, []);
    const confirmUninstall = useCallback(async () => {
        if (!pendingId)
            return;
        await uninstallPlugin(pendingId, pluginService);
        await onAfterUninstall();
        setPendingId(null);
    }, [pluginService, onAfterUninstall, pendingId, uninstallPlugin]);
    return { pendingPlugin, uninstalling, requestUninstall, cancelUninstall, confirmUninstall };
}
