import type { CSSProperties } from "react";
const WINDOWS_CAPTION_CONTROLS_DEFAULT_RIGHT_INSET_PX = 136;
export const WINDOWS_CAPTION_CONTROLS_RIGHT_INSET_VAR = "var(--windows-caption-controls-right-inset)";
type WindowsCaptionControlsStyle = CSSProperties & { "--windows-caption-controls-right-inset": string; "--windows-caption-control-width": string; };
export function createWindowsCaptionControlsStyle(_fallbackRightInsetPx = WINDOWS_CAPTION_CONTROLS_DEFAULT_RIGHT_INSET_PX): WindowsCaptionControlsStyle {
    return {
        "--windows-caption-controls-right-inset": `${WINDOWS_CAPTION_CONTROLS_DEFAULT_RIGHT_INSET_PX}px`,
        "--windows-caption-control-width": "calc(var(--windows-caption-controls-right-inset) / 3)",
    };
}
export const WINDOWS_CAPTION_CONTROL_CLASS = "h-full w-[var(--windows-caption-control-width,46px)] rounded-none";
