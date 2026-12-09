import type { ILCodeSessionService } from "@lcode/services";
import { type LCodeProvider, type LCodeWorkspacePrepareResult } from "@lcode/shared";
import { getChatErrorMessage } from "@/lib/chatPrepareError.js";
import { logger } from "@/logger.js";
import { lcodeWorkspacePresentationToConfigOptions } from "@/lib/lcodeSessionProjection.js";
export async function prepareWorkspaceWithLCodeSessionService(params: {
  workspacePath: string;
  workspaceIdentity?: string;
  provider: LCodeProvider;
  lcodeSessionService: Pick<ILCodeSessionService, "readWorkspacePresentation">;
}): Promise<LCodeWorkspacePrepareResult> {
  const startedAt = Date.now();
  logger.info("[lcode-workspace-presentation] workspace prepare start", { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity ?? null, provider: params.provider, });
  let presentation: Awaited<ReturnType<ILCodeSessionService["readWorkspacePresentation"]>>;
  try {
    presentation = await params.lcodeSessionService.readWorkspacePresentation({ workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
  } catch (error) {
    logger.warn("[lcode-workspace-presentation] readWorkspacePresentation failed", {
      workspacePath: params.workspacePath,
      workspaceIdentity: params.workspaceIdentity ?? null,
      provider: params.provider,
      durationMs: Date.now() - startedAt,
      error: getChatErrorMessage(error),
    });
    throw error;
  }
  const readPresentationDurationMs = Date.now() - startedAt;
  const configOptions = lcodeWorkspacePresentationToConfigOptions(presentation.mode);
  const totalDurationMs = Date.now() - startedAt;
  logger.info("[lcode-workspace-presentation] readWorkspacePresentation done", {
    workspacePath: params.workspacePath,
    workspaceIdentity: params.workspaceIdentity ?? null,
    provider: params.provider,
    readPresentationDurationMs,
    totalDurationMs,
    configOptionsCount: configOptions.length,
    modeCurrent: presentation.mode,
  });
  return {
    workspacePath: params.workspacePath,
    preparedSessionId: "",
    version: "LCode Protocol/1",
    provider: params.provider,
    configOptions,
    slashCommands: presentation.slashCommands,
  };
}
