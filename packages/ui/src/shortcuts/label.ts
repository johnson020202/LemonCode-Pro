import { parseShortcutBinding } from "@lcode/shared";
import { isAppleKeyboardPlatform, type KeyboardShortcutPlatformInfo } from "../lib/keyboardShortcuts.js";
export function formatShortcutBindingLabelParts(binding: string, platformInfo?: KeyboardShortcutPlatformInfo): string[] {
    const parsed = parseShortcutBinding(binding);
    if (parsed === null) {
        return [binding];
    }
    const displayKey = parsed.key === "=" ? "+" : parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key;
    const isApple = isAppleKeyboardPlatform(platformInfo);
    if (isApple) {
        const parts: string[] = [];
        if (parsed.altGr) {
            parts.push("\u2303", "\u2325");
        }
        else {
            if (parsed.ctrl) {
                parts.push("\u2303");
            }
            if (parsed.alt) {
                parts.push("\u2325");
            }
        }
        if (parsed.shift) {
            parts.push("\u21E7");
        }
        if (parsed.cmdOrCtrl) {
            parts.push("\u2318");
        }
        parts.push(displayKey);
        return parts;
    }
    const parts: string[] = [];
    if (parsed.cmdOrCtrl || parsed.ctrl) {
        parts.push("Ctrl");
    }
    if (parsed.altGr) {
        parts.push("Alt");
    }
    else if (parsed.alt) {
        parts.push("Alt");
    }
    if (parsed.shift) {
        parts.push("Shift");
    }
    parts.push(displayKey);
    return parts;
}
export function formatShortcutBindingLabel(binding: string, platformInfo?: KeyboardShortcutPlatformInfo): string {
    return formatShortcutBindingLabelParts(binding, platformInfo).join(isAppleKeyboardPlatform(platformInfo) ? " " : "+");
}
