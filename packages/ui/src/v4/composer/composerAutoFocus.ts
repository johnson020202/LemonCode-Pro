type ComposerAutoFocusDecision = "focus-now" | "defer" | "skip";
export interface ComposerAutoFocusOptions {
    autoFocusEnabled: boolean;
    disabled: boolean;
    isCoarseTouchDevice: boolean;
    isSurfaceHidden?: boolean;
}
export function resolveComposerAutoFocus({ autoFocusEnabled, disabled, isCoarseTouchDevice, isSurfaceHidden = false, }: ComposerAutoFocusOptions): ComposerAutoFocusDecision {
    if (!autoFocusEnabled || isCoarseTouchDevice || isSurfaceHidden)
        return "skip";
    if (disabled)
        return "defer";
    return "focus-now";
}
