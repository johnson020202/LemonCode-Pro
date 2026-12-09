import { migrateHomeBrandDataRootSync } from "@lcode/shared/node";
import { disposeServiceResourcesAndWait, getDataBaseDir, getAppConfigDir } from "@lcode/services/node";
import { LCODE_VERSION, SERVICE_AUTHORITY_MODE_ENV, formatLogPrefix, formatZodError, helloAckMessageSchema } from "@lcode/shared";
import type { HelloMessage, HelloAckMessage } from "@lcode/shared";
import { createStdioServer } from "./stdio.js";
import { registerStdioProcessLifecycle } from "./stdio-lifecycle.js";
import { createStdioServices } from "./stdioServices.js";
import { ensureRemoteServerDeviceMid } from "./stdioDeviceMid.js";
import { materializeBundledLCodeBuiltinProviderConfig, readBundledLCodeBuiltinProviderConfig } from "./bundledLCodeBuiltinProviderConfig.js";
const log = (...args: unknown[]) => console.error(formatLogPrefix("lcode-server:stdio", process.pid), ...args);
const stderrConsoleLog = (...args: unknown[]) => console.error(...args);
console.log = stderrConsoleLog;
console.info = stderrConsoleLog;
console.warn = stderrConsoleLog;
console.debug = stderrConsoleLog;
if (process.argv.includes("--version")) {
    process.stdout.write(LCODE_VERSION + "\n");
    process.exit(0);
}
async function main() {
    migrateHomeBrandDataRootSync(getDataBaseDir());
    const hello: HelloMessage = { type: "lcode-hello", version: LCODE_VERSION, platform: process.platform, arch: process.arch, pid: process.pid, };
    process.stdout.write(JSON.stringify(hello) + "\n");
    const ack = await waitForAck();
    log(`client connected: ${ack.clientId} (v${ack.version})`);
    await ensureRemoteServerDeviceMid({ log });
    const lcodeBuiltinProviderConfigFilePath = await materializeBundledLCodeBuiltinProviderConfig({ environmentConfigRoot: getAppConfigDir(), content: readBundledLCodeBuiltinProviderConfig(), });
    const { authorityModeParseResult, services } = createStdioServices({ env: process.env, lcodeBuiltinProviderConfigFilePath, });
    if (authorityModeParseResult.invalidRawValue) {
        log(`${SERVICE_AUTHORITY_MODE_ENV}=${authorityModeParseResult.invalidRawValue} 非法，按默认本机 Environment 权威模式启动`);
    }
    const stdioServer = createStdioServer(services);
    registerStdioProcessLifecycle({
        stdin: process.stdin,
        signalSource: process,
        log,
        stopRpc: () => stdioServer.stop(),
        dispose: () => disposeServiceResourcesAndWait(services),
        exit: (code) => process.exit(code),
    });
    log("stdio mode ready");
}
function waitForAck(): Promise<HelloAckMessage> {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            reject(new Error("Handshake timeout: no hello-ack received within 10s"));
        }, 10000);
        let buffer = "";
        const onData = (chunk: Buffer) => {
            buffer += chunk.toString("utf-8");
            const newlineIdx = buffer.indexOf("\n");
            if (newlineIdx !== -1) {
                const line = buffer.slice(0, newlineIdx).trim();
                process.stdin.removeListener("data", onData);
                clearTimeout(timeout);
                try {
                    const rawValue = JSON.parse(line);
                    const result = helloAckMessageSchema.safeParse(rawValue);
                    if (!result.success) {
                        reject(new Error(`Invalid hello-ack: ${formatZodError(result.error)}`));
                        return;
                    }
                    const msg = result.data as HelloAckMessage;
                    const remaining = buffer.slice(newlineIdx + 1);
                    if (remaining.length > 0) {
                        process.stdin.unshift(Buffer.from(remaining, "utf-8"));
                    }
                    resolve(msg);
                }
                catch (err) {
                    reject(new Error(`Failed to parse hello-ack: ${err}`));
                }
            }
        };
        process.stdin.on("data", onData);
    });
}
main().catch((err) => {
    log("fatal:", err);
    process.exit(1);
});
