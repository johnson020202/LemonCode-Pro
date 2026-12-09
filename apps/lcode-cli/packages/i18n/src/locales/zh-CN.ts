import type { LCodeCopy } from "../types.js";
export const zhCN: LCodeCopy = {
    locale: "zh-CN",
    cli: {
        errors: { localeUnsupported: (value) => `不支持的 --locale 值：${value}。支持的语言：en-US、zh-CN、auto。`, },
        help: (version) => `lcode ${version}

用法:
  lcode [command] [options]

不传 command 时，lcode 会打开全屏 TUI。

命令:
  app-server 运行 LCode Protocol stdio app server
  commands   列出自定义 slash commands（\`commands list\`）
  doctor     检查运行时和打包假设
  login [zai|bigmodel]  通过浏览器授权登录
  logout     删除共享的 Z.AI 登录凭据
  plugins    管理插件与市场（\`plugins list|install|uninstall|enable|disable|update|validate|marketplace ...\`；别名 plugin）
  skills     列出本地 skills（\`skills list\`）
  tui        打开终端 UI
  version    打印 CLI 版本

选项:
  -h, --help       显示帮助
  -v, --version    显示版本
  -p, --prompt <text>  单次运行 prompt，不打开 TUI
  --memory-bench   配合 --prompt 开启自动 Memory 提取并等待后退出（需已开启 Memory）
  --browser-use <mode> 启用 Browser Use backend（当前支持：headless）
  --surface <surface>  设置无头 prompt/app-server 的呈现面：terminal 或 desktop
  --browser-executable <path> headless Browser Use 使用的 Chrome/Chromium 路径
  --attach <path>  给 --prompt 附加本地文件；可重复传入
  --cwd <path>     从指定目录运行命令
  --disallowed-tools, --disallowedTools <tools...>
    从本次 prompt/TUI 的可用工具集中移除整个工具，不修改持久化配置。
    工具名用逗号或空格分隔，例如 "Bash Edit"。
    "Bash(git *)" 也会移除整个 Bash，不支持按命令内容匹配。
  --force-mcs      对 Anthropic provider 强制启用 mid-conversation system 投影
  --locale <locale>  UI 语言：en-US、zh-CN 或 auto
  --mode <mode>    prompt 权限模式：build、edit、plan 或 yolo（--prompt 默认 yolo）
  --resume <sessionId>  按 sessionId 恢复持久化 session（sess_...）
  --target <text>  在 headless 模式运行或设置 session goal
  --target-replace 替换 --target 已存在的 goal
  -c, --continue        恢复当前目录最近的 session
  --json           在支持的命令中输出机器可读 JSON
  --no-browser     不打开浏览器，只打印 OAuth URL
  --no-color       禁用 ANSI 颜色
  --verbose        打印更多诊断信息

Slash Commands:
  /help [command]       显示 slash command 帮助
  /login                使用 Z.AI OAuth 登录
  /logout               删除共享的 Z.AI 登录凭据
  /compact [instructions]  压缩当前对话
  /expert [status|resume|stop|<task>]  运行或管理 expert workflow
  /dwf [list|cancel|resume]  列出、取消或恢复 dynamic workflow run
  /fork [latest|checkpointId]  从 workspace checkpoint 派生新 session
  /mcp [list|status|connect|disconnect]  查看或管理 MCP servers
  /mode [mode]          查看或切换权限模式：build、edit、plan 或 yolo
  /model [id]           查看或切换当前 session 模型
  /new                  在 TUI 中开始新 session
  /resume [sessionId]   按 sessionId 恢复 session；省略时恢复当前 cwd 最新 session
  /rewind [latest|checkpointId]  查看最新 checkpoint 或恢复 workspace 文件
  /skill [name] [task]  列出 skills，或强制下一次 prompt 加载某个 skill
  /goal [action]        查看或设置当前 session goal
`,
    },
    tui: {
        copy: {
            copied: "\u5DF2\u590D\u5236\u9009\u4E2D\u6587\u672C\u5230\u526A\u8D34\u677F\u3002",
            failed: "\u65E0\u6CD5\u590D\u5236\u9009\u4E2D\u6587\u672C\u3002",
            unavailable: "\u5F53\u524D\u7EC8\u7AEF\u4E0D\u53EF\u7528\u6587\u672C\u526A\u8D34\u677F\u590D\u5236\u3002",
        },
        effort: { disabled: "\u5173\u95ED", enabled: "\u5F00\u542F", },
        input: {
            activeStatusHint: "esc to interrupt",
            busyPlaceholder: "\u8F93\u5165\u5185\u5BB9\u4F1A\u6392\u961F",
            placeholder: "\u8F93\u5165\u63D0\u793A\u8BCD",
            queuedMore: (count) => `还有 ${count} 条排队中`,
            queuedSubmitHint: "\u4E0B\u4E00\u6B21\u5DE5\u5177\u8C03\u7528\u540E\u63D0\u4EA4\u3002",
            queuedTitle: (count) => ` 队列（${count}） `,
            title: "\u8F93\u5165",
            noHistorySource: "\u672A\u914D\u7F6E\u8F93\u5165\u5386\u53F2\u6765\u6E90\u3002",
            noPreviousInput: "\u5F53\u524D\u9879\u76EE\u6CA1\u6709\u66F4\u65E9\u7684\u8F93\u5165\u3002",
            restoredPreviousInput: "\u5DF2\u6062\u590D\u4E0A\u4E00\u6761\u8F93\u5165\u3002",
            restoredPreviousInputWithAttachments: (count) => `已恢复上一条输入，包含 ${count} 个附件。`,
            restorePreviousInputFailed: "\u65E0\u6CD5\u6062\u590D\u4E0A\u4E00\u6761\u8F93\u5165\u3002",
            typePrompt: "\u8F93\u5165\u95EE\u9898\u540E\u6309 Enter\u3002",
        },
        loginRequired: {
            help: "\u8F93\u5165 /model \u67E5\u770B\u6A21\u578B\uFF0C\u6216\u8F93\u5165 /login \u8FDE\u63A5 Coding Plan \u8D26\u53F7\u3002",
            message: "\u6CA1\u6709\u53EF\u7528\u6A21\u578B\uFF0C\u8BF7\u914D\u7F6E Provider \u6216\u8F93\u5165 /login \u767B\u5F55\u3002",
            status: "\u6CA1\u6709\u53EF\u7528\u6A21\u578B\uFF0C\u8BF7\u914D\u7F6E Provider \u6216\u8F93\u5165 /login \u767B\u5F55\u3002",
            title: "\u9700\u8981\u914D\u7F6E\u6A21\u578B",
        },
        loginSetup: {
            emptyMessage: "\u6CA1\u6709\u53EF\u7528\u7684\u767B\u5F55\u9009\u9879\u3002",
            help: "\u4F7F\u7528 Up/Down \u9009\u62E9\uFF0CEnter \u786E\u8BA4\u3002",
            options: {
                bigmodelApiKey: {
                    inputPrimary: "\u8F93\u5165 BigModel Coding Plan API Key",
                    inputSecondary: "\u5728\u8FD9\u91CC\u7C98\u8D34 key\uFF0C\u8F93\u5165\u65F6\u4F1A\u9690\u85CF\u663E\u793A\u3002",
                    primary: "BigModel Coding Plan API Key",
                    secondary: "\u624B\u52A8\u7C98\u8D34 Coding Plan API key\u3002",
                },
                bigmodelOauth: {
                    pendingPrimary: "\u7B49\u5F85 BigModel \u6388\u6743",
                    pendingSecondary: "\u8BF7\u5728\u6D4F\u89C8\u5668\u91CC\u5B8C\u6210\u767B\u5F55\uFF0C\u6388\u6743\u6210\u529F\u540E\u4F1A\u81EA\u52A8\u7EE7\u7EED\u914D\u7F6E\u3002",
                    primary: "BigModel Coding Plan",
                    secondary: "\u6253\u5F00\u6D4F\u89C8\u5668\u767B\u5F55\uFF0CCLI \u4F1A\u81EA\u52A8\u67E5\u8BE2\u6388\u6743\u7ED3\u679C\u3002",
                },
                zaiApiKey: {
                    inputPrimary: "\u8F93\u5165 Z.AI Coding Plan API Key",
                    inputSecondary: "\u5728\u8FD9\u91CC\u7C98\u8D34 key\uFF0C\u8F93\u5165\u65F6\u4F1A\u9690\u85CF\u663E\u793A\u3002",
                    primary: "Z.AI Coding Plan API Key",
                    secondary: "\u624B\u52A8\u7C98\u8D34 Coding Plan API key\u3002",
                },
                zaiOauth: {
                    pendingPrimary: "\u7B49\u5F85 Z.AI \u6388\u6743",
                    pendingSecondary: "\u8BF7\u5728\u6D4F\u89C8\u5668\u91CC\u5B8C\u6210\u767B\u5F55\u3002\u6388\u6743\u5B8C\u6210\u540E\u4F1A\u7EE7\u7EED\u914D\u7F6E\u3002",
                    primary: "Z.AI Coding Plan",
                    secondary: "\u6253\u5F00\u6D4F\u89C8\u5668\u767B\u5F55\uFF0C\u5E76\u521B\u5EFA Coding Plan API key\u3002",
                },
            },
            pending: {
                cancelStatus: "\u5DF2\u53D6\u6D88\u767B\u5F55\u3002\u8BF7\u9009\u62E9\u914D\u7F6E\u65B9\u5F0F\u3002",
                help: "\u6309 Esc \u53D6\u6D88\uFF0C\u5E76\u8FD4\u56DE\u914D\u7F6E\u65B9\u5F0F\u9009\u62E9\u3002",
                status: "\u6B63\u5728\u7B49\u5F85\u6D4F\u89C8\u5668\u6388\u6743...",
            },
            input: {
                cancelStatus: "\u5DF2\u53D6\u6D88 API key \u8F93\u5165\u3002\u8BF7\u9009\u62E9\u914D\u7F6E\u65B9\u5F0F\u3002",
                clearStatus: "\u5DF2\u6E05\u7A7A API key \u8F93\u5165\u3002",
                emptyStatus: "API key \u4E0D\u80FD\u4E3A\u7A7A\u3002",
                help: "\u6309 Enter \u4FDD\u5B58 key\uFF0C\u6309 Esc \u8FD4\u56DE\u914D\u7F6E\u65B9\u5F0F\u9009\u62E9\u3002",
                placeholder: "\u7C98\u8D34 API key",
                status: "\u8F93\u5165 API key \u540E\u6309 Enter\u3002",
                submitStatus: "\u6B63\u5728\u4FDD\u5B58 API key...",
            },
            prompt: "\u9009\u62E9\u767B\u5F55\u6216 API key \u914D\u7F6E\u65B9\u5F0F\u3002",
            response: "\u9009\u62E9 Coding Plan \u63D0\u4F9B\u5546\u7684\u914D\u7F6E\u65B9\u5F0F\u3002",
            title: "\u914D\u7F6E Coding Plan",
        },
        model: {
            requestFailed: (message) => `模型请求失败：${message}`,
            responseReceived: "\u5DF2\u6536\u5230\u6A21\u578B\u56DE\u590D\u3002",
            responseReceivedWithTokens: (tokens) => `已收到模型回复。${tokens} tokens。`,
            retryScheduled: ({ attempt, delay, maxAttempts, reason }) => `将在 ${delay} 后重试模型请求 ${attempt}/${Math.max(1, maxAttempts - 1)}：${reason}`,
            streamStalled: "\u6A21\u578B\u6D41\u5F0F\u8F93\u51FA\u505C\u6EDE\u3002",
        },
        sidebar: {
            subagents: {
                title: "\u5B50\u4EE3\u7406",
                empty: "\u6682\u65E0\u5B50\u4EE3\u7406",
                emptyOutput: "\u5B50\u4EE3\u7406\u5C1A\u672A\u4EA7\u751F\u8F93\u51FA",
                back: "\u2190 \u8FD4\u56DE\u4E3B\u4F1A\u8BDD",
                readonly: "\u53EA\u8BFB \u00B7 Esc \u8FD4\u56DE",
                loading: "\u6B63\u5728\u52A0\u8F7D\u5B50\u4EE3\u7406\u8F93\u51FA\u2026",
                unavailable: "\u65E0\u6CD5\u8BFB\u53D6\u5B50\u4EE3\u7406\u8F93\u51FA",
                retry: "\u91CD\u8BD5",
                more: "\u52A0\u8F7D\u66F4\u591A",
                pendingMain: "\u4E3B\u4F1A\u8BDD\u9700\u8981\u4F60\u7684\u8F93\u5165\uFF0C\u8FD4\u56DE\u540E\u5904\u7406",
                ended: (count) => `已结束 (${count})`,
                status: {
                    running: "\u8FD0\u884C\u4E2D",
                    waiting: "\u7B49\u5F85\u8F93\u5165",
                    blocked: "\u963B\u585E",
                    success: "\u5DF2\u5B8C\u6210",
                    failed: "\u5931\u8D25",
                    cancelled: "\u5DF2\u53D6\u6D88",
                    lost: "\u5931\u8054",
                },
            },
            api: {
                empty: "\u8FD8\u6CA1\u6709 API \u8C03\u7528\u3002",
                model: "\u6A21\u578B",
                more: (count) => `还有 ${count} 条`,
                requests: "\u8BF7\u6C42",
                server: "\u670D\u52A1\u7AEF",
            },
            cache: {
                hit: "\u547D\u4E2D",
                lastHit: "\u4E0A\u6B21\u547D\u4E2D",
                lastMiss: "\u4E0A\u6B21\u672A\u547D\u4E2D",
                readWrite: ({ read, write }) => `读 ${read} / 写 ${write}`,
                total: "\u603B\u8BA1",
            },
            context: {
                cache: "\u7F13\u5B58",
                cacheReadWrite: "\u7F13\u5B58\u8BFB\u5199",
                inputOutput: "\u8F93\u5165/\u8F93\u51FA",
                reason: "\u63A8\u7406",
                tokens: "Tokens",
                used: "\u5DF2\u7528",
                window: "\u7A97\u53E3",
            },
            modifiedFiles: { empty: "\u8FD8\u6CA1\u6709\u6587\u4EF6\u53D8\u66F4\u3002", more: (count) => `还有 ${count} 个文件`, },
            mcp: {
                empty: "\u672A\u914D\u7F6E MCP server\u3002",
                loadFailed: "\u65E0\u6CD5\u83B7\u53D6 MCP \u72B6\u6001\u3002",
                loading: "\u6B63\u5728\u52A0\u8F7D MCP \u72B6\u6001...",
                more: (count) => `还有 ${count} 个`,
                servers: "\u670D\u52A1",
                status: {
                    connected: "\u5DF2\u8FDE\u63A5",
                    connecting: "\u8FDE\u63A5\u4E2D",
                    disabled: "\u5DF2\u7981\u7528",
                    disconnected: "\u672A\u8FDE\u63A5",
                    failed: "\u5931\u8D25",
                    untrusted: "\u672A\u4FE1\u4EFB",
                },
                summary: ({ connected, total }) => `${connected}/${total} 已连接`,
                tools: (count) => `${count} 工具`,
            },
            request: {
                complete: "\u5B8C\u6210",
                error: "\u9519\u8BEF",
                errorWithStatus: (statusCode) => `错误 ${statusCode}`,
                pending: "\u8FDB\u884C\u4E2D",
            },
            status: { last: "\u6700\u8FD1", },
            run: {
                draft: "\u8349\u7A3F",
                draftChars: (count) => `${count} 字符`,
                draftEmpty: "\u7A7A",
                messages: "\u6D88\u606F",
                mode: "\u6A21\u5F0F",
                model: "\u6A21\u578B",
                provider: "\u4F9B\u5E94\u5546",
                thought: "\u601D\u8003",
                trace: "Trace",
                turn: "\u56DE\u5408",
                workspace: "\u5DE5\u4F5C\u533A",
            },
            sections: {
                apis: "API",
                context: "\u4E0A\u4E0B\u6587",
                mcp: "MCP",
                modifiedFiles: "\u53D8\u66F4\u6587\u4EF6",
                run: "\u8FD0\u884C",
                status: "\u72B6\u6001",
                todos: "Todos",
            },
            shellSubtitle: "OpenTUI \u7EC8\u7AEF",
            title: "\u4FA7\u8FB9\u680F",
            todos: {
                empty: "\u8FD8\u6CA1\u6709 todo\u3002",
                more: (count) => `还有 ${count} 项`,
                progress: "\u8FDB\u5EA6",
            },
        },
        status: {
            compactFailed: "\u4E0A\u4E0B\u6587\u538B\u7F29\u5931\u8D25\u3002",
            compacted: "\u5BF9\u8BDD\u5DF2\u538B\u7F29\u3002",
            compacting: "\u6B63\u5728\u538B\u7F29\u4E0A\u4E0B\u6587...",
            interruptedStreamDiscarded: "\u5DF2\u4E22\u5F03\u4E2D\u65AD\u7684\u6A21\u578B\u6D41\u3002",
            modelCalling: "\u6B63\u5728\u8C03\u7528\u6A21\u578B...",
            permissionRequested: (toolName) => `正在请求 ${toolName} 权限。`,
            permissionResolved: (toolName) => `${toolName} 权限已处理。`,
            ready: "\u5C31\u7EEA\u3002",
            recoveringStream: "\u6B63\u5728\u6062\u590D\u4E2D\u65AD\u7684\u6A21\u578B\u6D41...",
            retryingStream: "\u6B63\u5728\u91CD\u8BD5\u6A21\u578B\u6D41...",
            sessionResumed: "Session \u5DF2\u6062\u590D\u3002",
            targetChanged: (action) => `目标 ${action}。`,
            thinking: "\u601D\u8003\u4E2D...",
            toolCompleted: (toolName) => `工具 ${toolName} 已完成。`,
            toolFailed: (toolName) => `工具 ${toolName} 失败。`,
            toolPending: (toolName) => `工具 ${toolName} 等待中。`,
            toolRunning: (toolName) => `工具 ${toolName} 运行中。`,
            turnFailed: "\u672C\u8F6E\u5931\u8D25\u3002",
        },
        terminal: {
            starting: "\u6B63\u5728\u542F\u52A8 LCode\u2026 Ctrl+C \u9000\u51FA",
            requiresInteractive: "TUI \u9700\u8981\u4EA4\u4E92\u5F0F\u7EC8\u7AEF\u3002",
        },
        transcript: {
            compact: {
                completed: "\u4E0A\u4E0B\u6587\u5DF2\u538B\u7F29",
                failed: "\u4E0A\u4E0B\u6587\u538B\u7F29\u5931\u8D25",
                interrupted: "\u4E0A\u4E0B\u6587\u538B\u7F29\u5DF2\u4E2D\u65AD",
                retry: (command) => `Ctrl-R 重试 ${command}`,
                retrying: ({ attempt, maxAttempts }) => maxAttempts > 0
                    ? `正在重试压缩上下文（${attempt}/${maxAttempts}）`
                    : "\u6B63\u5728\u91CD\u8BD5\u538B\u7F29\u4E0A\u4E0B\u6587",
                skipped: "\u4E0A\u4E0B\u6587\u5DF2\u662F\u6700\u65B0\uFF0C\u65E0\u9700\u538B\u7F29",
                started: "\u6B63\u5728\u538B\u7F29\u4E0A\u4E0B\u6587",
            },
            roles: { agent: "Agent", system: "System", user: "User", },
            thought: { complete: "\u601D\u8003", thinking: "\u601D\u8003\u4E2D...", },
            title: "\u5BF9\u8BDD",
            workflow: {
                actors: "actors\uFF1A",
                actorRow: ({ name, status }) => `${name} - ${status}`,
                usage: ({ spentTokens }) => `用量：${spentTokens} tokens`,
                collapsed: ({ label, status, nodesSettled, nodesTotal }) => `工作流 ${label} - ${status}（${nodesSettled}/${nodesTotal} 步）`,
                error: (message) => `错误：${message}`,
                expandHint: "+ \u5C55\u5F00",
                collapseHint: "- \u6536\u8D77",
                log: "\u65E5\u5FD7\uFF1A",
                nodes: ({ nodesSettled, nodesTotal }) => `已结算 ${nodesSettled}/${nodesTotal} 步`,
                result: (preview) => `结果：${preview}`,
                status: {
                    completed: "\u5DF2\u5B8C\u6210",
                    errored: "\u51FA\u9519",
                    pending: "\u5F85\u542F\u52A8",
                    running: "\u8FD0\u884C\u4E2D",
                    stopped: "\u5DF2\u505C\u6B62",
                },
                stopReason: {
                    user: "\u4F60\u505C\u6B62\u7684",
                    model: "\u4EE3\u7406\u505C\u6B62\u7684",
                    provider: "\u6A21\u578B\u4FA7\u9519\u8BEF",
                    interrupted: "\u8FDB\u7A0B\u5DF2\u9000\u51FA",
                    superseded: "\u5DF2\u88AB\u8C03\u6574\u540E\u7684 run \u66FF\u4EE3",
                },
                truncated: "\uFF08\u5DF2\u622A\u65AD\u2014\u2014\u5B8C\u6574\u4E8B\u5B9E\u5728 run \u7684\u4E8B\u4EF6\u65E5\u5FD7\u91CC\uFF09",
                interruptedNotice: ({ label, runId }) => `工作流 ${label} 被打断，可恢复：/dwf resume ${runId}`,
            },
        },
        selection: {
            defaultHelp: "Enter \u9009\u62E9\uFF0CEsc \u53D6\u6D88",
            disabled: (reason) => ` [已禁用：${reason}]`,
            filterLine: ({ filter, help }) => `筛选: ${filter || "-"} | ${help ?? "Enter \u9009\u62E9\uFF0CEsc \u53D6\u6D88"}`,
            noFilter: "-",
        },
        fileMention: {
            empty: "\u6CA1\u6709\u5339\u914D\u7684\u5DE5\u4F5C\u533A\u8DEF\u5F84\u3002",
            loading: "\u6B63\u5728\u8BFB\u53D6\u5DE5\u4F5C\u533A\u8DEF\u5F84...",
            row: ({ path, selected }) => `${selected ? ">" : " "} ${path}`,
            title: "\u6587\u4EF6",
        },
        slash: { title: "\u547D\u4EE4", row: ({ name, selected, summary }) => `${selected ? ">" : " "} /${name}  ${summary}`, },
    },
};
