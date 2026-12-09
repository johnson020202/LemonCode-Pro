import { LCODE_AGENT_PROVIDER } from "@lcode/shared";
import type { IRemoteBackend } from "@lcode/server/remote/backend.js";
import { type DeployLoggers, waitForClose } from "@lcode/server/remote/deployShared.js";
import { quotePosixPathArg } from "@lcode/server/remote/posixShell.js";
export async function repairLegacyRemoteOfficialPluginDirectoryPermissions(params: { backend: IRemoteBackend; loggers: DeployLoggers; remoteOfficialPluginDir: string; }): Promise<boolean> {
    params.loggers.logWarn(`[lcode-agent-deploy] ${LCODE_AGENT_PROVIDER}: 检查并修复旧 builtin plugin 目录权限 ${params.remoteOfficialPluginDir}`);
    const quotedRemoteOfficialPluginDir = quotePosixPathArg(params.remoteOfficialPluginDir);
    const stream = await params.backend.exec(`if [ -d ${quotedRemoteOfficialPluginDir} ]; then command chmod -R u+rwX ${quotedRemoteOfficialPluginDir}; fi`);
    try {
        await waitForClose(stream);
        return true;
    }
    catch (error) {
        params.loggers.logWarn(`[lcode-agent-deploy] ${LCODE_AGENT_PROVIDER}: 修复旧 builtin plugin 目录权限失败，将继续尝试替换 packages: ${error instanceof Error ? error.message : String(error)}`);
        return false;
    }
}
