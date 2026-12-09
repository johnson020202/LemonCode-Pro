import { useEffect, useMemo } from "react";
import type { IClientScenesService } from "@lcode/services";
import { isClientScenesBusinessError, useClientScenesResource } from "@/hooks/useClientScenesResource.js";
import { logger } from "@/logger.js";
import { mapClientScenesToDraftSuggestedPromptItems, type DraftSuggestedPromptItem } from "@/v4/draftSuggestedPromptItems.js";
export function useDraftSuggestedPromptItems({ clientScenesService, rpcReady, workspaceKey, }: { clientScenesService: IClientScenesService; rpcReady: boolean; workspaceKey: string; }): DraftSuggestedPromptItem[] {
    const clientScenes = useClientScenesResource(clientScenesService, { enabled: rpcReady, });
    useEffect(() => {
        const error = clientScenes.error;
        if (!error)
            return;
        if (isClientScenesBusinessError(error)) {
            logger.warn("[v4-suggested-prompts] Client scenes \u8FD4\u56DE\u5931\u8D25\uFF0C\u63A8\u8350\u5217\u8868\u4FDD\u6301\u4E3A\u7A7A", { code: error.code, message: error.responseMessage, workspaceKey, });
            return;
        }
        logger.warn("[v4-suggested-prompts] Client scenes \u8BF7\u6C42\u5931\u8D25\uFF0C\u63A8\u8350\u5217\u8868\u4FDD\u6301\u4E3A\u7A7A", { error: error.message, workspaceKey, });
    }, [clientScenes.error, workspaceKey]);
    return useMemo(() => mapClientScenesToDraftSuggestedPromptItems(clientScenes.scenes), [clientScenes.scenes]);
}
