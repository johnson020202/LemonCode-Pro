import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicWritePrivateTextFile, withFileLock } from "@lcode/shared/node";
import { decodeLCodeBuiltinRelease, serializeLCodeBuiltinRelease } from "./lcode-builtin-release.js";
export interface MaterializeLCodeBuiltinProviderConfigOptions { readonly environmentConfigRoot: string; readonly content: string; }
export async function materializeLCodeBuiltinProviderConfig(options: MaterializeLCodeBuiltinProviderConfigOptions): Promise<string> {
    const content = `${serializeLCodeBuiltinRelease(decodeLCodeBuiltinRelease(JSON.parse(options.content)))}\n`;
    const filePath = join(options.environmentConfigRoot, "runtime", "provider", "bundled", "lcode-builtin.json");
    await withFileLock(filePath, async () => {
        if ((await readOptionalFile(filePath)) !== content) {
            await atomicWritePrivateTextFile(filePath, content);
        }
    });
    return filePath;
}
async function readOptionalFile(filePath: string): Promise<string | null> {
    try {
        return await readFile(filePath, "utf8");
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return null;
        throw error;
    }
}
function isNodeError(error: unknown): error is NodeJS.ErrnoException {
    return error instanceof Error && "code" in error;
}
