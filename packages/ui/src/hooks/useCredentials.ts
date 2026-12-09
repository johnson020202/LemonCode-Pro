import { useCallback } from "react";
import { useServices } from "./useServices.js";
export function useCredentials() {
    const { credentialService } = useServices();
    const load = useCallback((key: string) => credentialService.load(key), [credentialService]);
    const save = useCallback((key: string, value: string) => credentialService.save(key, value), [credentialService]);
    const del = useCallback((key: string) => credentialService.delete(key), [credentialService]);
    return { load, save, delete: del };
}
export function useAuthToken() {
    const { credentialService, oauthService } = useServices();
    const getToken = useCallback(async () => {
        const activeProvider = await oauthService.getActiveProvider();
        if (!activeProvider) {
            return null;
        }
        const namespacedToken = await credentialService.load(`oauth:${activeProvider}:access_token`);
        if (namespacedToken) {
            return namespacedToken;
        }
        if (activeProvider === "bigmodel") {
            return credentialService.load("auth_token");
        }
        return null;
    }, [credentialService, oauthService]);
    const setToken = useCallback(async (token: string) => {
        const activeProvider = await oauthService.getActiveProvider();
        if (!activeProvider) {
            throw new Error("\u5F53\u524D\u6CA1\u6709 active provider\uFF0C\u65E0\u6CD5\u5199\u5165 auth token");
        }
        await credentialService.save(`oauth:${activeProvider}:access_token`, token);
    }, [credentialService, oauthService]);
    const clearToken = useCallback(async () => {
        const activeProvider = await oauthService.getActiveProvider();
        if (!activeProvider) {
            return;
        }
        await credentialService.delete(`oauth:${activeProvider}:access_token`);
        if (activeProvider === "bigmodel") {
            await credentialService.delete("auth_token");
        }
    }, [credentialService, oauthService]);
    return { getToken, setToken, clearToken };
}
