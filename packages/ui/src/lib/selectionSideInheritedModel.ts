import type { ModelSelectionView } from "@lcode/provider";
import type { SessionConfigState } from "@lcode/shared/lcode-protocol-v4";
import { createComposerSubmissionConfig } from "@/v4/composer/composerSubmissionConfig.js";
export function resolveSelectionSideInheritedModel(config: SessionConfigState | null | undefined, view: ModelSelectionView | null) {
    if (!config)
        return null;
    return (createComposerSubmissionConfig({
        mode: config.mode,
        modelSelection: { providerId: config.provider, modelId: config.model, options: { reasoningLevel: config.thought }, },
    }, view)?.modelSelection ?? null);
}
