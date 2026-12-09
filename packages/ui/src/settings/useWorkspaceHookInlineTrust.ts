import { useCallback, useEffect, useRef, useState } from "react";
import type { Hook } from "@lcode/shared";
import type { IHooksService } from "@lcode/services";
import { toast } from "@/components/ui/toast.js";
import { useServices } from "@/hooks/useServices.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { useHooksStore } from "@/store/hooksStore.js";
import { findWorkspaceHookCommandBinding, findWorkspaceHookReviewBinding, useWorkspaceHookReviewStore } from "@/store/workspaceHookReviewStore.js";
import { trustWorkspaceHookWithReview } from "./workspaceHookReviewCommands.js";
import { didWorkspaceHookReviewSettle, resolveWorkspaceHookReasonCodeMessageId, shouldSilenceStaleRejection } from "./workspaceHookTrustState.js";
export function useWorkspaceHookInlineTrust(input: { workspacePath?: string | null; workspaceIdentity?: string; hooksService?: IHooksService; rpcReady?: boolean; }) {
    const { intl } = useLCodeIntl();
    const contextServices = useServices();
    const hooksService = input.rpcReady === false
        ? undefined
        : (input.hooksService ??
            (input.rpcReady === true ? contextServices.hooksService : undefined));
    const canUseHooksService = hooksService !== undefined;
    const refreshHooks = useHooksStore((state) => state.refresh);
    const [trustingHookId, setTrustingHookId] = useState<string | null>(null);
    const activeReview = useWorkspaceHookReviewStore((state) => findWorkspaceHookReviewBinding(state.bindings, input.workspacePath, input.workspaceIdentity));
    const activeReviewInteractionId = activeReview?.request.interactionId;
    const hasWorkspaceGrantAuthority = canUseHooksService && Boolean(hooksService!.grantWorkspaceHookTrust);
    const trustActionAvailable = useWorkspaceHookReviewStore((state) => hasWorkspaceGrantAuthority ||
        Boolean(findWorkspaceHookReviewBinding(state.bindings, input.workspacePath, input.workspaceIdentity) ??
            findWorkspaceHookCommandBinding(state.commandBindings, input.workspacePath, input.workspaceIdentity)));
    const previousReviewInteractionId = useRef(activeReviewInteractionId);
    useEffect(() => {
        const settled = didWorkspaceHookReviewSettle({ previousInteractionId: previousReviewInteractionId.current, currentInteractionId: activeReviewInteractionId, });
        previousReviewInteractionId.current = activeReviewInteractionId;
        if (!settled || !input.workspacePath || !canUseHooksService)
            return;
        const service = hooksService!;
        const target = { workspacePath: input.workspacePath, workspaceIdentity: input.workspaceIdentity, };
        void refreshHooks(service, target);
    }, [
        activeReviewInteractionId,
        canUseHooksService,
        hooksService,
        input.workspaceIdentity,
        input.workspacePath,
        refreshHooks,
    ]);
    const trustHook = useCallback(async (hook: Hook) => {
        if (!canUseHooksService)
            return;
        const service = hooksService!;
        setTrustingHookId(hook.id);
        try {
            const result = await trustWorkspaceHookWithReview({
                hook,
                workspacePath: input.workspacePath,
                workspaceIdentity: input.workspaceIdentity,
                ...(service.grantWorkspaceHookTrust
                    ? { grantWithoutSession: (target) => service.grantWorkspaceHookTrust!(target), }
                    : {}),
            });
            if (!result.accepted) {
                const currentBinding = findWorkspaceHookReviewBinding(useWorkspaceHookReviewStore.getState().bindings, input.workspacePath, input.workspaceIdentity);
                const hasLivePendingBinding = Boolean(currentBinding);
                if (!shouldSilenceStaleRejection({ reasonCode: result.reasonCode, hasLivePendingBinding, })) {
                    toast(intl.formatMessage({ id: resolveWorkspaceHookReasonCodeMessageId(result.reasonCode), }));
                }
                return;
            }
            await refreshHooks(service, { workspacePath: input.workspacePath, workspaceIdentity: input.workspaceIdentity, });
        }
        catch (cause) {
            logger.error("[workspace-hook-trust] \u884C\u5185\u4FE1\u4EFB\u547D\u4EE4\u5931\u8D25", { cause });
            toast(cause instanceof Error ? cause.message : String(cause));
        }
        finally {
            setTrustingHookId(null);
        }
    }, [ canUseHooksService, hooksService, input.workspaceIdentity, input.workspacePath, intl, refreshHooks, ]);
    return { activeReviewInteractionId, trustActionAvailable, trustingHookId, trustHook, };
}
