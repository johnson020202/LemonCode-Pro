import type { IRemoteBackend, StdioStream } from "@lcode/server/remote/backend.js";
import { waitForClose } from "@lcode/server/remote/deployShared.js";
export type RemoteDownloadTool = "curl" | "wget";
export type RemoteSha256Tool = "sha256sum" | "shasum" | "openssl";
export interface RemoteAssetTools { download: RemoteDownloadTool; tar: "tar"; sha256: RemoteSha256Tool; }
interface RemoteAssetPreflightLoggers { log: (...args: unknown[]) => void; }
export async function detectRemoteAssetTools(backend: IRemoteBackend, loggers: RemoteAssetPreflightLoggers): Promise<RemoteAssetTools> {
    loggers.log("[remote-assets] preflight: checking remote download tools");
    const stream = await backend.exec(buildPreflightCommand());
    const stdoutPromise = collectStdout(stream);
    await waitForClose(stream);
    const stdout = await stdoutPromise;
    const values = parseToolLines(stdout);
    const download = parseDownloadTool(values.download);
    const tar = values.tar === "tar" ? "tar" : null;
    const sha256 = parseSha256Tool(values.sha256);
    if (!download) {
        throw new Error("\u8FDC\u7AEF\u670D\u52A1\u5668\u7F3A\u5C11 curl \u6216 wget\uFF0C\u65E0\u6CD5\u76F4\u63A5\u4E0B\u8F7D LCode \u8FDC\u7A0B\u8D44\u6E90\u3002\u8BF7\u5B89\u88C5 curl/wget\uFF0C\u6216\u5207\u56DE\u201C\u672C\u5730\u4E0B\u8F7D\u540E\u4E0A\u4F20\u201D\u3002");
    }
    if (!tar) {
        throw new Error("\u8FDC\u7AEF\u670D\u52A1\u5668\u7F3A\u5C11 tar\uFF0C\u65E0\u6CD5\u89E3\u538B LCode \u8FDC\u7A0B\u8D44\u6E90\u3002\u8BF7\u5B89\u88C5 tar\uFF0C\u6216\u5207\u56DE\u201C\u672C\u5730\u4E0B\u8F7D\u540E\u4E0A\u4F20\u201D\u3002");
    }
    if (!sha256) {
        throw new Error("\u8FDC\u7AEF\u670D\u52A1\u5668\u7F3A\u5C11 sha256sum\u3001shasum \u6216 openssl\uFF0C\u65E0\u6CD5\u6821\u9A8C LCode \u8FDC\u7A0B\u8D44\u6E90\u3002\u8BF7\u5B89\u88C5\u5176\u4E2D\u4E00\u4E2A\u6821\u9A8C\u5DE5\u5177\uFF0C\u6216\u5207\u56DE\u201C\u672C\u5730\u4E0B\u8F7D\u540E\u4E0A\u4F20\u201D\u3002");
    }
    loggers.log(`[remote-assets] preflight: selected tools download=${download} tar=${tar} sha256=${sha256}`);
    return { download, tar, sha256 };
}
function buildPreflightCommand(): string {
    return [
        "download=",
        "if command -v curl >/dev/null 2>&1; then download=curl; elif command -v wget >/dev/null 2>&1; then download=wget; fi",
        "tar_tool=",
        "if command -v tar >/dev/null 2>&1; then tar_tool=tar; fi",
        "sha_tool=",
        "if command -v sha256sum >/dev/null 2>&1; then sha_tool=sha256sum; elif command -v shasum >/dev/null 2>&1; then sha_tool=shasum; elif command -v openssl >/dev/null 2>&1; then sha_tool=openssl; fi",
        "printf 'download=%s\ntar=%s\nsha256=%s\n' \"$download\" \"$tar_tool\" \"$sha_tool\"",
    ].join("; ");
}
function parseToolLines(stdout: string): Record<string, string> {
    const values: Record<string, string> = {};
    for (const line of stdout.split("\n")) {
        const separatorIndex = line.indexOf("=");
        if (separatorIndex <= 0) {
            continue;
        }
        values[line.slice(0, separatorIndex)] = line.slice(separatorIndex + 1).trim();
    }
    return values;
}
function parseDownloadTool(value?: string): RemoteDownloadTool | null {
    return value === "curl" || value === "wget" ? value : null;
}
function parseSha256Tool(value?: string): RemoteSha256Tool | null {
    return value === "sha256sum" || value === "shasum" || value === "openssl" ? value : null;
}
async function collectStdout(stream: StdioStream): Promise<string> {
    return new Promise((resolve) => {
        let stdout = "";
        let settled = false;
        let closeFallbackTimer: ReturnType<typeof setTimeout> | null = null;
        const clearCloseFallback = () => {
            if (!closeFallbackTimer) {
                return;
            }
            clearTimeout(closeFallbackTimer);
            closeFallbackTimer = null;
        };
        const settle = () => {
            if (settled) {
                return;
            }
            settled = true;
            clearCloseFallback();
            resolve(stdout);
        };
        const scheduleCloseFallback = () => {
            if (settled) {
                return;
            }
            clearCloseFallback();
            closeFallbackTimer = setTimeout(settle, 50);
        };
        stream.stdout.on("data", (chunk: Buffer | string) => {
            stdout += chunk.toString();
            if (closeFallbackTimer) {
                scheduleCloseFallback();
            }
        });
        stream.stdout.on("end", settle);
        stream.stdout.on("close", settle);
        stream.stdout.on("error", settle);
        stream.onClose(scheduleCloseFallback);
    });
}
