export type QuickPickCommandIcon = "book" | "browser" | "community" | "diff" | "feedback" | "folder" | "login" | "logout" | "message" | "mcp" | "settings" | "sidebarClose" | "sidebarOpen" | "skills" | "themeDark" | "themeLight" | "terminal";
export type QuickPickCommandSectionId = "suggested" | "chat" | "navigation" | "panels" | "configure" | "app";
export const QUICK_PICK_SECTION_ORDER: QuickPickCommandSectionId[] = [ "suggested", "chat", "navigation", "panels", "configure", "app", ];
export interface QuickPickCommand {
    id: string;
    sectionId: QuickPickCommandSectionId;
    titleId: string;
    icon: QuickPickCommandIcon;
    shortcut?: string;
    keywords: string[];
    disabled?: boolean;
    run: () => void | Promise<void>;
}
interface QuickPickCommandHandlers {
    createTask: () => void;
    openWorkspace: () => void;
    openSettings: () => void;
    openSkillsSettings: () => void;
    openMcpSettings: () => void;
    switchTheme: () => void;
    openFeedback: () => void | Promise<void>;
    openCommunity: () => void | Promise<void>;
    openProductDocs: () => void | Promise<void>;
    login?: () => void | Promise<void>;
    logout?: () => void | Promise<void>;
    toggleSidebar: () => void;
    toggleTerminal: () => void;
    togglePreview: () => void;
    openTerminalTab: () => void;
    openBrowserTab: () => void;
    openReviewTab: () => void;
}
interface CreateQuickPickCommandsOptions {
    allowOpenWorkspace: boolean;
    canOpenCommunity: boolean;
    isSidebarVisible: boolean;
    isLoggedIn: boolean;
    supportsEmbeddedBrowser?: boolean;
    supportsTerminal?: boolean;
    supportsReview?: boolean;
    themeTarget: "dark" | "light";
    shortcuts: { newTask: string; openWorkspace: string; toggleSidebar: string; toggleTerminal: string; };
    handlers: QuickPickCommandHandlers;
}
export function createQuickPickCommands({ allowOpenWorkspace, canOpenCommunity, isSidebarVisible, isLoggedIn, supportsEmbeddedBrowser = true, supportsTerminal = true, supportsReview = true, themeTarget, shortcuts, handlers, }: CreateQuickPickCommandsOptions): QuickPickCommand[] {
    const commands: QuickPickCommand[] = [
        {
            id: "new-task",
            sectionId: "suggested",
            titleId: "quickPick.command.newTask",
            icon: "message",
            shortcut: shortcuts.newTask,
            keywords: ["new", "task", "\u4EFB\u52A1", "\u65B0\u4EFB\u52A1", "\u65B0\u5EFA\u4EFB\u52A1"],
            run: handlers.createTask,
        },
        {
            id: "open-workspace",
            sectionId: "suggested",
            titleId: "quickPick.command.openWorkspace",
            icon: "folder",
            shortcut: shortcuts.openWorkspace,
            keywords: ["open", "workspace", "folder", "project", "\u6253\u5F00", "\u6587\u4EF6\u5939", "\u9879\u76EE"],
            disabled: !allowOpenWorkspace,
            run: handlers.openWorkspace,
        },
        {
            id: "suggested-settings",
            sectionId: "suggested",
            titleId: "quickPick.command.settings",
            icon: "settings",
            keywords: ["settings", "preferences", "\u914D\u7F6E", "\u8BBE\u7F6E"],
            run: handlers.openSettings,
        },
        {
            id: "toggle-sidebar",
            sectionId: "panels",
            titleId: "quickPick.command.toggleSidebar",
            icon: isSidebarVisible ? "sidebarClose" : "sidebarOpen",
            shortcut: shortcuts.toggleSidebar,
            keywords: ["sidebar", "left sidebar", "toggle sidebar", "\u4FA7\u680F", "\u4FA7\u8FB9\u680F", "\u5207\u6362\u4FA7\u680F"],
            run: handlers.toggleSidebar,
        },
        {
            id: "toggle-terminal",
            sectionId: "panels",
            titleId: "quickPick.command.toggleTerminal",
            icon: "terminal",
            shortcut: shortcuts.toggleTerminal,
            keywords: ["terminal", "shell", "console", "\u7EC8\u7AEF"],
            run: handlers.toggleTerminal,
        },
        ...(supportsEmbeddedBrowser
            ? [
                {
                    id: "toggle-preview",
                    sectionId: "panels",
                    titleId: "quickPick.command.togglePreview",
                    icon: "browser",
                    keywords: [
                        "preview",
                        "browser",
                        "web",
                        "show",
                        "hide",
                        "\u9884\u89C8",
                        "\u6D4F\u89C8\u5668",
                        "\u7F51\u9875",
                        "\u663E\u793A",
                        "\u9690\u85CF",
                    ],
                    run: handlers.togglePreview,
                } satisfies QuickPickCommand,
            ]
            : []),
        {
            id: "add-terminal-tab",
            sectionId: "panels",
            titleId: "quickPick.command.addTerminalTab",
            icon: "terminal",
            keywords: ["add", "terminal", "tab", "new terminal", "\u6DFB\u52A0\u7EC8\u7AEF", "\u7EC8\u7AEF\u6807\u7B7E"],
            run: handlers.openTerminalTab,
        },
        ...(supportsEmbeddedBrowser
            ? [
                {
                    id: "add-browser-tab",
                    sectionId: "panels",
                    titleId: "quickPick.command.addBrowserTab",
                    icon: "browser",
                    keywords: ["add", "browser", "tab", "preview", "\u6DFB\u52A0\u6D4F\u89C8\u5668", "\u6D4F\u89C8\u5668\u6807\u7B7E"],
                    run: handlers.openBrowserTab,
                } satisfies QuickPickCommand,
            ]
            : []),
        {
            id: "add-review-tab",
            sectionId: "panels",
            titleId: "quickPick.command.addReviewTab",
            icon: "diff",
            keywords: ["add", "review", "diff", "changes", "\u6DFB\u52A0\u5BA1\u67E5", "\u5BA1\u67E5\u6807\u7B7E", "\u53D8\u66F4"],
            run: handlers.openReviewTab,
        },
        {
            id: "settings",
            sectionId: "configure",
            titleId: "quickPick.command.settings",
            icon: "settings",
            keywords: ["settings", "preferences", "\u914D\u7F6E", "\u8BBE\u7F6E"],
            run: handlers.openSettings,
        },
        {
            id: "switch-theme",
            sectionId: "configure",
            titleId: themeTarget === "dark"
                ? "quickPick.command.switchThemeToDark"
                : "quickPick.command.switchThemeToLight",
            icon: themeTarget === "dark" ? "themeDark" : "themeLight",
            keywords: ["theme", "dark", "light", "\u4E3B\u9898", "\u6DF1\u8272", "\u6D45\u8272"],
            run: handlers.switchTheme,
        },
        {
            id: "skills-settings",
            sectionId: "configure",
            titleId: "quickPick.command.skills",
            icon: "skills",
            keywords: ["skills", "skill", "\u914D\u7F6E", "\u6280\u80FD"],
            run: handlers.openSkillsSettings,
        },
        {
            id: "mcp-settings",
            sectionId: "configure",
            titleId: "quickPick.command.mcpServers",
            icon: "mcp",
            keywords: ["mcp", "server", "servers", "MCP", "\u670D\u52A1\u5668"],
            run: handlers.openMcpSettings,
        },
    ];
    commands.push({
        id: "feedback",
        sectionId: "app",
        titleId: "quickPick.command.feedback",
        icon: "feedback",
        keywords: [
            "feedback",
            "issue",
            "support",
            "tickets",
            "\u95EE\u9898\u4E0A\u62A5",
            "\u95EE\u9898\u53CD\u9988",
            "\u53CD\u9988",
            "\u6211\u7684\u53CD\u9988",
            "\u5DE5\u5355",
        ],
        run: handlers.openFeedback,
    });
    if (canOpenCommunity) {
        commands.push({
            id: "community",
            sectionId: "app",
            titleId: "quickPick.command.community",
            icon: "community",
            keywords: ["community", "users", "chat", "\u7528\u6237\u793E\u7FA4", "\u793E\u7FA4"],
            run: handlers.openCommunity,
        });
    }
    commands.push({
        id: "product-docs",
        sectionId: "app",
        titleId: "quickPick.command.productDocs",
        icon: "book",
        keywords: ["docs", "documentation", "product docs", "\u6587\u6863", "\u4EA7\u54C1\u6587\u6863"],
        run: handlers.openProductDocs,
    });
    if (isLoggedIn && handlers.logout) {
        commands.push({
            id: "logout",
            sectionId: "app",
            titleId: "quickPick.command.logout",
            icon: "logout",
            keywords: ["disconnect", "logout", "sign out", "\u65AD\u5F00\u8FDE\u63A5", "\u767B\u51FA"],
            run: handlers.logout,
        });
    }
    else if (!isLoggedIn && handlers.login) {
        commands.push({
            id: "login",
            sectionId: "app",
            titleId: "quickPick.command.login",
            icon: "login",
            keywords: ["connect", "login", "sign in", "\u8FDE\u63A5", "\u767B\u5F55"],
            run: handlers.login,
        });
    }
    return commands.filter((command) => (supportsTerminal ||
        (command.id !== "toggle-terminal" && command.id !== "add-terminal-tab")) &&
        (supportsReview || command.id !== "add-review-tab"));
}
