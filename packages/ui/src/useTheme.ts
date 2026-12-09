import { useEffect, useState, useCallback } from "react";
export type Theme = "light" | "dark" | "zai-light" | "zai-dark" | "sepia-light" | "midnight-blue" | "forest-dark" | "cyberpunk-neon" | "claude-warm" | "codex-terminal" | "system";
export type ResolvedTheme = "light" | "dark";
export type ThemeBase = "light" | "dark" | "dynamic";
export interface ThemeOption {
    id: Theme;
    base: ThemeBase;
    labelKey: string;
    swatch: { bg: string; fg: string; primary: string; };
}
const STORAGE_KEY = "lcode-theme";
const BROWSER_THEME_SURFACE_ATTRIBUTE = "data-lcode-browser-theme-surface";
export const THEME_OPTIONS: readonly ThemeOption[] = [
    {
        id: "system",
        base: "dynamic",
        labelKey: "settings.themeMode.system",
        swatch: { bg: "#f8f8f8", fg: "#000000", primary: "#007aff" },
    },
    {
        id: "zai-dark",
        base: "dark",
        labelKey: "settings.themeMode.zai-dark",
        swatch: { bg: "#000000", fg: "#ffffff", primary: "#0a84ff" },
    },
    {
        id: "zai-light",
        base: "light",
        labelKey: "settings.themeMode.zai-light",
        swatch: { bg: "#f8f8f8", fg: "#0d0d0d", primary: "#0b7fff" },
    },
    {
        id: "sepia-light",
        base: "light",
        labelKey: "settings.themeMode.sepia-light",
        swatch: { bg: "#f6f1e7", fg: "#3f382e", primary: "#8a5a1e" },
    },
    {
        id: "midnight-blue",
        base: "dark",
        labelKey: "settings.themeMode.midnight-blue",
        swatch: { bg: "#0d1424", fg: "#e6ebf5", primary: "#5b9dff" },
    },
    {
        id: "forest-dark",
        base: "dark",
        labelKey: "settings.themeMode.forest-dark",
        swatch: { bg: "#101812", fg: "#d9e2d9", primary: "#7fbf8e" },
    },
    {
        id: "cyberpunk-neon",
        base: "dark",
        labelKey: "settings.themeMode.cyberpunk-neon",
        swatch: { bg: "#070913", fg: "#e8f7ff", primary: "#00f0ff" },
    },
    {
        id: "claude-warm",
        base: "light",
        labelKey: "settings.themeMode.claude-warm",
        swatch: { bg: "#faf9f5", fg: "#141413", primary: "#d97757" },
    },
    {
        id: "codex-terminal",
        base: "dark",
        labelKey: "settings.themeMode.codex-terminal",
        swatch: { bg: "#0d1117", fg: "#e6edf3", primary: "#10a37f" },
    },
];
function getSystemTheme(): ResolvedTheme {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
export function resolveTheme(theme: Theme): ResolvedTheme {
    if (theme === "system") {
        return getSystemTheme();
    }
    const option = THEME_OPTIONS.find((candidate) => candidate.id === normalizeThemePreference(theme));
    if (option && option.base !== "dynamic") {
        return option.base;
    }
    return theme === "dark" ? "dark" : "light";
}
export function normalizeThemePreference(theme: Theme): Theme {
    if (theme === "dark")
        return "zai-dark";
    if (theme === "light")
        return "zai-light";
    return theme;
}
export function isThemeValue(value: unknown): value is Theme {
    return (value === "light" ||
        value === "dark" ||
        THEME_OPTIONS.some((option) => option.id === value));
}
function setThemeMetaContent(name: "theme-color" | "color-scheme", content: string) {
    let meta = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!meta) {
        meta = document.createElement("meta");
        meta.name = name;
        document.head.append(meta);
    }
    meta.content = content;
}
function syncBrowserThemeSurface(resolved: ResolvedTheme) {
    const root = document.documentElement;
    if (typeof root.hasAttribute !== "function" ||
        !root.hasAttribute(BROWSER_THEME_SURFACE_ATTRIBUTE)) {
        return;
    }
    root.setAttribute(BROWSER_THEME_SURFACE_ATTRIBUTE, resolved);
    root.style.colorScheme = resolved;
    setThemeMetaContent("color-scheme", resolved);
    const background = getComputedStyle(root).getPropertyValue("--color-background").trim();
    if (background) {
        setThemeMetaContent("theme-color", background);
    }
}
const APPLIED_THEME_CLASS_NAMES = [ "theme-zai-light", "theme-zai-dark", "theme-sepia-light", "theme-midnight-blue", "theme-forest-dark", "theme-cyberpunk-neon", "theme-claude-warm", "theme-codex-terminal", ] as const;
export function applyTheme(theme: Theme) {
    const resolved = resolveTheme(theme);
    const appliedTheme = theme === "system"
        ? resolved === "dark"
            ? "zai-dark"
            : "zai-light"
        : normalizeThemePreference(theme);
    const root = document.documentElement;
    root.classList.toggle("dark", resolved === "dark");
    for (const className of APPLIED_THEME_CLASS_NAMES) {
        root.classList.toggle(className, className === `theme-${appliedTheme}`);
    }
    syncBrowserThemeSurface(resolved);
    notifyNativeShellTheme(resolved);
}
function notifyNativeShellTheme(resolved: ResolvedTheme): void {
    if (typeof window === "undefined")
        return;
    const bridge = (window as { lemonAndroid?: { postMessage(message: string): void; }; }).lemonAndroid;
    if (typeof bridge?.postMessage !== "function")
        return;
    try {
        bridge.postMessage(`theme ${resolved}`);
    }
    catch {
    }
}
export function useTheme() {
    const [theme, setThemeState] = useState<Theme>(() => {
        const saved = localStorage.getItem(STORAGE_KEY);
        return isThemeValue(saved) ? normalizeThemePreference(saved) : "zai-dark";
    });
    const setTheme = useCallback((t: Theme) => {
        const normalizedTheme = normalizeThemePreference(t);
        localStorage.setItem(STORAGE_KEY, normalizedTheme);
        setThemeState(normalizedTheme);
        applyTheme(normalizedTheme);
    }, []);
    useEffect(() => {
        applyTheme(theme);
        if (theme !== "system")
            return;
        const mq = window.matchMedia("(prefers-color-scheme: dark)");
        const handler = () => applyTheme("system");
        mq.addEventListener("change", handler);
        return () => mq.removeEventListener("change", handler);
    }, [theme]);
    return { theme, setTheme } as const;
}
