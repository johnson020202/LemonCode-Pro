import { LCODE_AGENT_RUNTIME, LCODE_AGENT_PROVIDER, type RemoteResourcePackageId } from "@lcode/shared";
import type { IRemoteBackend, RemoteEnvironment } from "@lcode/server/remote/backend.js";
import { REMOTE_BASE, type DeployLoggers, type RemoteAssetDeployOptions, waitForClose } from "@lcode/server/remote/deployShared.js";
import type { RemoteAssetInstaller } from "@lcode/server/remote/remoteAssetInstaller.js";
import { buildWriteLiteralFileCommand } from "@lcode/server/remote/posixShell.js";
import { deployDevelopmentLCodeAgentRuntime } from "@lcode/server/remote/lcodeAgentDevDeploy.js";
import { buildRemoteAgentBundleWrapper, isRemoteAgentBundleWrapperCurrent, REMOTE_AGENT_BUNDLE_NAME } from "@lcode/server/remote/lcodeAgentBundleWrapper.js";
import { deployRemoteAgentWrapper, isWslBackend } from "@lcode/server/remote/lcodeAgentWrapperDeploy.js";
import { buildRemoteAgentOfficialPluginDir, buildRemoteAgentOfficialPluginRequiredPaths, buildRemoteAgentOfficialPluginSourceRelativePath, REMOTE_AGENT_OFFICIAL_PLUGIN_REQUIRED_RELATIVE_PATHS } from "@lcode/server/remote/lcodeAgentOfficialPluginAssets.js";
import { repairLegacyRemoteOfficialPluginDirectoryPermissions } from "@lcode/server/remote/lcodeAgentOfficialPluginPermissionRepair.js";
import { checkRemoteAssetComponentIdentity, writeRemoteAssetComponentMeta } from "@lcode/server/remote/remoteAssetLiveIdentity.js";
const REMOTE_AGENT_RUNTIME_BASE = `${REMOTE_BASE}/agents`;
export interface DeployLCodeAgentRuntimeOptions extends RemoteAssetDeployOptions {
    platformArch: string;
    installer: RemoteAssetInstaller;
    selectedResourcePackageIds?: RemoteResourcePackageId[];
    force?: boolean;
}
function isSelectedLCodeAgentComponent(componentId: string, selectedResourcePackageIds: readonly RemoteResourcePackageId[] | undefined): boolean {
    return (!selectedResourcePackageIds ||
        selectedResourcePackageIds.includes(componentId as RemoteResourcePackageId));
}
async function shouldSkipLCodeAgentDeploy(params: {
    backend: IRemoteBackend;
    remoteBinaryPath: string;
    remoteBundlePath: string;
    runtimeResourceDir: string;
    expectedArtifactSha256: string | null;
    componentId: string;
    platformArch: string;
    force: boolean;
    missingOfficialPluginAssetPaths: string[];
    installer: RemoteAssetInstaller;
    loggers: DeployLoggers;
}): Promise<boolean> {
    if (params.force) {
        return false;
    }
    if (!params.expectedArtifactSha256) {
        params.loggers.logWarn(`[remote-assets] ${params.installer.mode === "remote-download" ? "download required" : "upload required"}: component=${params.componentId} reason=manifest SHA unavailable`);
        return false;
    }
    const identityDecision = await checkRemoteAssetComponentIdentity(params.backend, { componentId: params.componentId, platformArch: params.platformArch, expectedIdentity: { sha256: params.expectedArtifactSha256 }, });
    if (identityDecision.shouldDeploy) {
        params.loggers.logWarn(`[remote-assets] ${params.installer.mode === "remote-download" ? "download required" : "upload required"}: component=${params.componentId} reason=${identityDecision.reason}`);
        return false;
    }
    if (!(await params.backend.exists(params.remoteBinaryPath))) {
        params.loggers.logWarn(`[remote-assets] ${params.installer.mode === "remote-download" ? "download required" : "upload required"}: component=${params.componentId} reason=remote wrapper missing path=${params.remoteBinaryPath}`);
        return false;
    }
    if (isWslBackend(params.backend)) {
        try {
            const remoteWrapper = await params.backend.readFile(params.remoteBinaryPath);
            if (!isRemoteAgentBundleWrapperCurrent(remoteWrapper, params.runtimeResourceDir)) {
                params.loggers.logWarn(`[remote-assets] ${params.installer.mode === "remote-download" ? "download required" : "upload required"}: component=${params.componentId} reason=wsl wrapper stale path=${params.remoteBinaryPath}`);
                return false;
            }
        }
        catch {
            return false;
        }
    }
    if (!(await params.backend.exists(params.remoteBundlePath))) {
        params.loggers.logWarn(`[remote-assets] ${params.installer.mode === "remote-download" ? "download required" : "upload required"}: component=${params.componentId} reason=remote bundle missing path=${params.remoteBundlePath}`);
        return false;
    }
    if (params.missingOfficialPluginAssetPaths.length > 0) {
        params.loggers.logWarn(`[remote-assets] ${params.installer.mode === "remote-download" ? "download required" : "upload required"}: component=${params.componentId} reason=official plugin assets missing paths=${params.missingOfficialPluginAssetPaths.join(",")}`);
        return false;
    }
    params.loggers.log(`[lcode-agent-deploy] ${LCODE_AGENT_PROVIDER}: 制品 SHA ${params.expectedArtifactSha256} 已部署，跳过`);
    return true;
}
async function findMissingRemoteOfficialPluginAssetPaths(backend: IRemoteBackend, remoteProviderDir: string): Promise<string[]> {
    const missingPaths: string[] = [];
    for (const remotePath of buildRemoteAgentOfficialPluginRequiredPaths(remoteProviderDir)) {
        if (!(await backend.exists(remotePath))) {
            missingPaths.push(remotePath);
        }
    }
    return missingPaths;
}
export async function deployLCodeAgentRuntime(backend: IRemoteBackend, env: RemoteEnvironment, options: DeployLCodeAgentRuntimeOptions, loggers: DeployLoggers): Promise<void> {
    const provider = LCODE_AGENT_PROVIDER;
    const runtime = LCODE_AGENT_RUNTIME;
    const componentId = provider;
    if (!isSelectedLCodeAgentComponent(componentId, options.selectedResourcePackageIds)) {
        loggers.log(`[lcode-agent-deploy] ${provider}: 未选择资源包 ${componentId}，跳过检查和部署`);
        return;
    }
    const binaryName = runtime.resolveEntrySegments(env.platform).at(-1);
    if (!binaryName) {
        loggers.logWarn(`[lcode-agent-deploy] ${provider}: 无法解析 agent 入口名称，跳过部署`);
        return;
    }
    const remoteProviderDir = `${REMOTE_AGENT_RUNTIME_BASE}/${runtime.bundledResourceDir}`;
    const remoteVersionFile = `${remoteProviderDir}/.version`;
    const remoteBinaryPath = `${remoteProviderDir}/${binaryName}`;
    const remoteBundlePath = `${remoteProviderDir}/${REMOTE_AGENT_BUNDLE_NAME}`;
    const remoteOfficialPluginDir = buildRemoteAgentOfficialPluginDir(remoteProviderDir);
    const missingOfficialPluginAssetPaths = await findMissingRemoteOfficialPluginAssetPaths(backend, remoteProviderDir);
    if (await deployDevelopmentLCodeAgentRuntime(backend, {
        runtimeVersion: runtime.version,
        runtimeResourceDir: runtime.bundledResourceDir,
        remoteProviderDir,
        remoteVersionFile,
        remoteBinaryPath,
        force: Boolean(options.force),
    }, loggers)) {
        return;
    }
    let expectedArtifactSha256: string | null = null;
    try {
        expectedArtifactSha256 =
            (await options.installer.resolveComponentSha256?.(componentId)) ?? null;
    }
    catch (error) {
        loggers.logWarn(`[lcode-agent-deploy] ${provider}: 读取 manifest SHA 失败，将重新部署: ${String(error)}`);
    }
    if (await shouldSkipLCodeAgentDeploy({
        backend,
        remoteBinaryPath,
        remoteBundlePath,
        runtimeResourceDir: runtime.bundledResourceDir,
        expectedArtifactSha256,
        componentId,
        platformArch: options.platformArch,
        force: Boolean(options.force),
        missingOfficialPluginAssetPaths,
        installer: options.installer,
        loggers,
    })) {
        return;
    }
    loggers.log(`[lcode-agent-deploy] ${provider}: 开始部署 v${runtime.version}...`);
    const forceRefreshRuntimeAsset = Boolean(options.force);
    const permissionRepairSucceeded = await repairLegacyRemoteOfficialPluginDirectoryPermissions({ backend, loggers, remoteOfficialPluginDir, });
    const installBundle = () => options.installer.installFile({
        componentId,
        sourceRelativePath: `${runtime.bundledResourceDir}/${options.platformArch}/${REMOTE_AGENT_BUNDLE_NAME}`,
        remotePath: remoteBundlePath,
        executable: false,
        forceRefresh: forceRefreshRuntimeAsset,
    });
    const installOfficialPluginPackages = () => options.installer.installDirectory({
        componentId,
        sourceRelativePath: buildRemoteAgentOfficialPluginSourceRelativePath({ runtimeResourceDir: runtime.bundledResourceDir, platformArch: options.platformArch, }),
        remoteDir: remoteOfficialPluginDir,
        requiredRelativePaths: [...REMOTE_AGENT_OFFICIAL_PLUGIN_REQUIRED_RELATIVE_PATHS],
        forceRefresh: forceRefreshRuntimeAsset,
    });
    if (permissionRepairSucceeded) {
        await installBundle();
        await installOfficialPluginPackages();
    }
    else {
        await installOfficialPluginPackages();
        await installBundle();
    }
    await deployRemoteAgentWrapper({ backend, content: buildRemoteAgentBundleWrapper(runtime.bundledResourceDir), remoteWrapperPath: remoteBinaryPath, });
    const versionStream = await backend.exec(buildWriteLiteralFileCommand(remoteVersionFile, runtime.version));
    await waitForClose(versionStream);
    if (expectedArtifactSha256) {
        await writeRemoteAssetComponentMeta(backend, {
            id: componentId,
            version: runtime.version,
            sha256: expectedArtifactSha256,
            platformArch: options.platformArch,
        });
    }
    loggers.log(`[lcode-agent-deploy] ${provider}: 部署完成 v${runtime.version}`);
}
