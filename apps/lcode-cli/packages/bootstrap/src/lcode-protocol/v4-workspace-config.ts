import { getLCodeAgentModeSelectOptions, normalizeAvailableLCodeMode } from "@lcode/shared";
import type { LCodeSessionSettingsState, LCodeSlashCommand } from "@lcode/shared";
import type { WorkspaceConfigState } from "@lcode/shared/lcode-protocol-v4";
import { mapSessionSettings } from "./mapper.js";
import { listProtocolSlashCommands } from "./slash-commands.js";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
function toV4WorkspaceConfigState(settings: LCodeSessionSettingsState, slashCommands: readonly LCodeSlashCommand[]): WorkspaceConfigState {
    return {
        configOptions: [
            {
                id: "mode",
                name: "Mode",
                category: "mode",
                type: "select",
                currentValue: normalizeAvailableLCodeMode(settings.mode.current),
                options: getLCodeAgentModeSelectOptions(),
            },
        ],
        slashCommands: slashCommands.map((command) => ({
            name: command.name,
            description: command.description,
            ...(command.inputHint !== undefined ? { inputHint: command.inputHint } : {}),
            ...(command.source !== undefined ? { source: command.source } : {}),
        })),
    };
}
export async function buildLiveWorkspaceConfigStateV4(context: LCodeProtocolAgentServerContext, workspaceId: string): Promise<WorkspaceConfigState | null> {
    const record = Array.from(context.sessions.values()).find((candidate) => candidate.workspace.workspaceKey === workspaceId);
    if (!record)
        return null;
    const settings = await mapSessionSettings(record.app);
    const slashCommands = await listProtocolSlashCommands({
        dynamicWorkflowEnabled: context.appRuntimePreferences.dynamicWorkflowEnabled,
        env: context.deps.env,
        logger: context.logger,
        workingDirectory: record.workspace.workspacePath,
    });
    return toV4WorkspaceConfigState(settings, slashCommands);
}
