import type { ConnectConfig } from "ssh2";
export const SSH_READY_TIMEOUT_MS = 60000;
export const SSH_KEEPALIVE_INTERVAL_MS = 15000;
export const SSH_KEEPALIVE_COUNT_MAX = 3;
interface SSHConnectConfigInput {
    host: string;
    port?: number;
    username: string;
    privateKey?: string | Buffer;
    passphrase?: string;
    password?: string;
    agent?: string;
}
function isMissingPrivateKeyPassphraseMessage(message: string): boolean {
    return /encrypted .*private .*key detected, but no passphrase given/i.test(message);
}
function isInvalidPrivateKeyPassphraseMessage(message: string): boolean {
    return /(bad passphrase|key integrity check failed|unable to authenticate data)/i.test(message);
}
export function buildSSHConnectConfig(input: SSHConnectConfigInput): ConnectConfig {
    const hasPassword = typeof input.password === "string" && input.password.length > 0;
    const resolvedAgent = input.agent ?? (hasPassword ? undefined : process.env["SSH_AUTH_SOCK"]);
    return {
        host: input.host,
        port: input.port ?? 22,
        username: input.username,
        privateKey: input.privateKey,
        passphrase: input.passphrase,
        password: hasPassword ? input.password : undefined,
        agent: resolvedAgent,
        readyTimeout: SSH_READY_TIMEOUT_MS,
        keepaliveInterval: SSH_KEEPALIVE_INTERVAL_MS,
        keepaliveCountMax: SSH_KEEPALIVE_COUNT_MAX,
        tryKeyboard: hasPassword,
    };
}
export function createKeyboardInteractiveResponder(password?: string) {
    return (_name: string, _instructions: string, _lang: string, prompts: Array<{ prompt: string; echo: boolean; }>, finish: (responses: string[]) => void) => {
        if (!password || prompts.length === 0) {
            finish([]);
            return;
        }
        finish(prompts.map(() => password));
    };
}
export function normalizeSSHConnectError(error: unknown): Error {
    if (typeof error === "object" &&
        error !== null &&
        "level" in error &&
        (error as { level?: string; }).level === "client-authentication") {
        return new Error("SSH \u8BA4\u8BC1\u5931\u8D25\uFF1A\u8BF7\u68C0\u67E5\u7528\u6237\u540D\u3001\u5BC6\u7801\u6216\u79C1\u94A5\u914D\u7F6E");
    }
    if (typeof error === "object" &&
        error !== null &&
        "level" in error &&
        (error as { level?: string; }).level === "client-timeout") {
        return new Error(`SSH 连接握手超时：未能在 ${SSH_READY_TIMEOUT_MS / 1000} 秒内建立 SSH 会话，请检查网络、服务器 SSH 服务或终端 SSH 配置差异`);
    }
    if (error instanceof Error) {
        if (isMissingPrivateKeyPassphraseMessage(error.message)) {
            return new Error("SSH \u79C1\u94A5\u9700\u8981\u53E3\u4EE4\uFF1A\u68C0\u6D4B\u5230\u52A0\u5BC6\u79C1\u94A5\uFF0C\u4F46\u5F53\u524D\u672A\u63D0\u4F9B\u79C1\u94A5\u53E3\u4EE4");
        }
        if (isInvalidPrivateKeyPassphraseMessage(error.message)) {
            return new Error("SSH \u79C1\u94A5\u53E3\u4EE4\u9519\u8BEF\uFF1A\u65E0\u6CD5\u89E3\u5BC6\u79C1\u94A5\uFF0C\u8BF7\u68C0\u67E5\u79C1\u94A5\u53E3\u4EE4\u662F\u5426\u6B63\u786E");
        }
        return error;
    }
    if (typeof error === "string" && error.length > 0) {
        return new Error(error);
    }
    return new Error("SSH \u8FDE\u63A5\u5931\u8D25");
}
