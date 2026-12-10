export type TaskTopicTone =
    | "blue"
    | "emerald"
    | "amber"
    | "violet"
    | "rose"
    | "cyan"
    | "indigo"
    | "slate";

export interface ChineseTaskTopic {
    /** 2–4 字中文主题标签（显示在左侧任务栏标题前，按对话内容自动匹配与变化） */
    readonly tag: string;
    /** 提炼后的简洁中文主题标题 */
    readonly displayTitle: string;
    readonly tone: TaskTopicTone;
    readonly badgeClassName: string;
}

const TONE_BADGE_CLASSES: Record<TaskTopicTone, string> = {
    rose: "bg-rose-500/14 text-rose-600 dark:bg-rose-400/16 dark:text-rose-300",
    emerald: "bg-emerald-500/14 text-emerald-700 dark:bg-emerald-400/16 dark:text-emerald-300",
    blue: "bg-sky-500/14 text-sky-700 dark:bg-sky-400/16 dark:text-sky-300",
    violet: "bg-violet-500/14 text-violet-700 dark:bg-violet-400/16 dark:text-violet-300",
    amber: "bg-amber-500/15 text-amber-700 dark:bg-amber-400/16 dark:text-amber-300",
    cyan: "bg-cyan-500/14 text-cyan-700 dark:bg-cyan-400/16 dark:text-cyan-300",
    indigo: "bg-indigo-500/14 text-indigo-700 dark:bg-indigo-400/16 dark:text-indigo-300",
    slate: "bg-foreground/8 text-foreground-subtle dark:bg-foreground/12 dark:text-foreground-subtle",
};

interface TopicRule {
    readonly tag: string;
    readonly tone: TaskTopicTone;
    readonly pattern: RegExp;
}

const TOPIC_RULES: readonly TopicRule[] = [
    {
        tag: "远控",
        tone: "cyan",
        pattern: /扫码|远控|远程|同步|重连|断开|后台|5g|wifi|中继|隧道|手机|安卓|android|mirror|relay|websocket|ws|pairing/i,
    },
    {
        tag: "控屏",
        tone: "indigo",
        pattern: /computer\s*use|cua|电脑控制|控屏|授权|辅助功能|屏幕录制|tcc|截图|点击|键鼠|自动化操作/i,
    },
    {
        tag: "修复",
        tone: "rose",
        pattern: /修复|报错|白屏|崩溃|卡顿|卡死|失败|异常|问题|bug|fix|error|crash|stuck|debug|排查|解决/i,
    },
    {
        tag: "优化",
        tone: "emerald",
        pattern: /优化|提速|性能|内存|耗电|并发|多任务|流畅|加速|重构|精简|perf|optimiz|refactor|speed|turbo/i,
    },
    {
        tag: "界面",
        tone: "violet",
        pattern: /界面|主题|配色|样式|皮肤|赛博|暗黑|深色|状态栏|通知栏|布局|窗格|分屏|侧边栏|ui|ux|css|theme|layout|sidebar|modal/i,
    },
    {
        tag: "模型",
        tone: "amber",
        pattern: /模型|供应商|api|key|token|claude|codex|openai|gemini|deepseek|glm|ollama|prompt|提示词|插件|mcp|skill|agent/i,
    },
    {
        tag: "发布",
        tone: "blue",
        pattern: /打包|构建|发布|安装|部署|签名|证书|dmg|apk|exe|zip|github|release|docker|deploy|build|ci|cd|阿里云|cloudflare/i,
    },
    {
        tag: "数据",
        tone: "emerald",
        pattern: /数据|表格|excel|csv|sql|sqlite|数据库|统计|报表|图表|分析|查询|爬取|爬虫/i,
    },
    {
        tag: "文档",
        tone: "amber",
        pattern: /文档|周报|总结|报告|方案|ppt|word|markdown|readme|翻译|润色|写作|计划|需求/i,
    },
    {
        tag: "开发",
        tone: "blue",
        pattern: /代码|开发|实现|新增|添加|功能|接口|脚本|函数|组件|rust|swift|kotlin|java|python|typescript|react|node|git/i,
    },
];

const BOILERPLATE_PREFIX_RE = /^(?:(?:请|麻烦|帮我|帮忙|你|您|给我|可以|能否|能不能|想要|我想|需要|试着|尝试|直接|立刻|马上|顺便|再|重新|继续|彻底|永久|解决一下|处理一下|看下|看一下|检查一下|排查一下|测试一下|分析一下|写一个|做一个|改一下|优化一下|修复一下|打开|把)[，,、\s]*)+/u;

const ENGLISH_FALLBACK_TOPICS: ReadonlyArray<readonly [RegExp, string]> = [
    [/\b(fix|bug|error|crash|debug|issue)\b/i, "问题排查与修复"],
    [/\b(refactor|optimiz|perf|speed|fast)\b/i, "代码重构与优化"],
    [/\b(deploy|build|release|ci|docker)\b/i, "构建与部署发布"],
    [/\b(ui|ux|css|style|theme|layout|component)\b/i, "界面样式调整"],
    [/\b(api|auth|login|oauth|token|provider)\b/i, "接口与鉴权配置"],
    [/\b(test|spec|verify|e2e)\b/i, "功能测试与验证"],
    [/\b(doc|readme|summary|report|plan)\b/i, "文档整理与总结"],
    [/\b(data|sql|db|table|chart|csv)\b/i, "数据处理与分析"],
    [/\b(mobile|android|ios|sync|remote|ws)\b/i, "移动端同步联调"],
];

function stripNoise(raw: string): string {
    return raw
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/https?:\/\/\S+/gi, " ")
        .replace(/(?:\/[\w.-]+){2,}/g, " ")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/^#+\s*/u, "")
        .replace(/^[\s"'`“”‘’【】\[\]()（）]+|[\s"'`“”‘’]+$/gu, "")
        .replace(/\s+/g, " ")
        .trim();
}

function truncateChineseSummary(text: string, maxChars = 16): string {
    const chars = Array.from(text);
    if (chars.length <= maxChars) {
        return text;
    }
    return `${chars.slice(0, maxChars - 1).join("").trim()}…`;
}

function condenseToConciseChineseTitle(raw: string): string {
    const cleaned = stripNoise(raw);
    if (!cleaned) {
        return "新对话";
    }
    const hasChinese = /[\u3400-\u9fff]/u.test(cleaned);
    if (!hasChinese) {
        for (const [re, zh] of ENGLISH_FALLBACK_TOPICS) {
            if (re.test(cleaned)) {
                return zh;
            }
        }
        return truncateChineseSummary(cleaned, 18);
    }
    // 如果本身已经是简洁的中文标题（<= 16 字且无句号/分号拆分），原样保留（通常来自 LLM 动态总结或用户命名）
    const chars = Array.from(cleaned);
    if (chars.length <= 16 && !/[。！？!?\n]/.test(cleaned)) {
        const trimmed = cleaned.replace(/[，,、：:；;。！？!?]+$/u, "").trim();
        return trimmed || cleaned;
    }
    // 对长提示词：去掉客套前缀，取第一核心意群并提炼至 <= 16 字
    const withoutPrefix = cleaned.replace(BOILERPLATE_PREFIX_RE, "").trim() || cleaned;
    const segments = withoutPrefix
        .split(/[。！？!?\n；;]+/u)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
    let primary = segments[0] ?? withoutPrefix;
    // 若首句依然过长，按逗号再收窄，尽量保留核心主题词
    if (Array.from(primary).length > 18) {
        const clauses = primary
            .split(/[，,]+/u)
            .map((s) => s.trim())
            .filter((s) => s.length >= 2);
        const substantive = clauses.find((c) => !/^(?:我现在|我刚才|但是|不过|其实|然后|并且|就是|这个|那个)$/u.test(c));
        if (substantive) {
            primary = substantive;
        }
    }
    primary = primary.replace(BOILERPLATE_PREFIX_RE, "").replace(/[，,、：:；;。！？!?]+$/u, "").trim() || cleaned;
    return truncateChineseSummary(primary, 16);
}

export function deriveChineseTaskTopic(rawTitle: string | undefined | null): ChineseTaskTopic {
    const normalized = typeof rawTitle === "string" ? rawTitle.trim() : "";
    if (!normalized) {
        return {
            tag: "对话",
            displayTitle: "新对话",
            tone: "slate",
            badgeClassName: TONE_BADGE_CLASSES.slate,
        };
    }
    let matched: TopicRule | null = null;
    for (const rule of TOPIC_RULES) {
        if (rule.pattern.test(normalized)) {
            matched = rule;
            break;
        }
    }
    const tone: TaskTopicTone = matched?.tone ?? "slate";
    const tag = matched?.tag ?? "对话";
    const displayTitle = condenseToConciseChineseTitle(normalized);
    return {
        tag,
        displayTitle,
        tone,
        badgeClassName: TONE_BADGE_CLASSES[tone],
    };
}
