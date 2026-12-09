import { useEffect, useMemo } from "react";
import { isValidCronExpr, type IClientScenesService } from "@lcode/services";
import { isClientScenesBusinessError, useClientScenesResource } from "@/hooks/useClientScenesResource.js";
import { logger } from "@/logger.js";
import { mapClientScenesToAutomationTemplates, type AutomationTemplateCatalog } from "@/settings/automationTemplateCatalog.js";
type AutomationTemplateCatalogState = AutomationTemplateCatalog & { loading: boolean; };
export function useAutomationTemplates(clientScenesService: IClientScenesService): AutomationTemplateCatalogState {
    const { scenes, loading, error } = useClientScenesResource(clientScenesService);
    const catalog = useMemo(() => mapClientScenesToAutomationTemplates(scenes, isValidCronExpr), [scenes]);
    useEffect(() => {
        if (!error)
            return;
        if (isClientScenesBusinessError(error)) {
            logger.warn("[automation-templates] Client Scenes \u8FD4\u56DE\u5931\u8D25\uFF0C\u4FDD\u7559\u624B\u52A8\u521B\u5EFA\u5165\u53E3", { code: error.code, message: error.responseMessage, });
            return;
        }
        logger.warn("[automation-templates] Client Scenes \u8BF7\u6C42\u5931\u8D25\uFF0C\u4FDD\u7559\u624B\u52A8\u521B\u5EFA\u5165\u53E3", { error: error.message, });
    }, [error]);
    useEffect(() => {
        if (catalog.rejectedScheduledTemplateIds.length === 0)
            return;
        logger.warn("[automation-templates] \u5DF2\u62D2\u7EDD\u6807\u9898\u4E3A\u7A7A\u6216\u8C03\u5EA6\u65E0\u6CD5\u5B89\u5168\u7F16\u8F91\u7684\u5B9A\u65F6\u6A21\u677F", { templateIds: catalog.rejectedScheduledTemplateIds, });
    }, [catalog.rejectedScheduledTemplateIds]);
    return { ...catalog, loading, };
}
