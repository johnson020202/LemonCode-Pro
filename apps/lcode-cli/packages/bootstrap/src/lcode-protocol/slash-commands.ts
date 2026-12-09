import { BUILTIN_LCODE_SLASH_COMMAND_HELP_ENTRIES, type LCodeSlashCommand } from "@lcode/shared";
import { listLCodeCustomCommands, type ListLCodeCustomCommandsOptions } from "../custom-commands.js";
import { APP_PROTOCOL_APP_ONLY_BUILTIN_SLASH_COMMANDS, APP_PROTOCOL_VISIBLE_BUILTIN_SLASH_COMMAND_NAMES, isReservedLCodeSlashCommandName } from "../slash-command-surface.js";
const DYNAMIC_WORKFLOW_SLASH_COMMAND_NAMES = new Set(["workflow", "lemon"]);
export interface ListProtocolSlashCommandsOptions extends ListLCodeCustomCommandsOptions { dynamicWorkflowEnabled?: boolean; }
export async function listProtocolSlashCommands(options: ListProtocolSlashCommandsOptions = {}): Promise<LCodeSlashCommand[]> {
    const builtins = listAppProtocolBuiltinSlashCommands();
    let customCommands: Awaited<ReturnType<typeof listLCodeCustomCommands>>["commands"] = [];
    try {
        const outcome = await listLCodeCustomCommands(options);
        customCommands = outcome.commands;
    }
    catch {
        customCommands = [];
    }
    return pinWorkflowAfterGoal([
        ...builtins,
        ...customCommands
            .filter((command) => !command.disableNonInteractive)
            .filter((command) => !isReservedLCodeSlashCommandName(command.name))
            .filter((command) => options.dynamicWorkflowEnabled !== false ||
            !DYNAMIC_WORKFLOW_SLASH_COMMAND_NAMES.has(command.name))
            .map((command) => ({
            description: command.description,
            inputHint: `/${command.name}${command.argumentHint ? ` ${command.argumentHint}` : ""}`,
            name: command.name,
            source: "custom" as const,
        })),
    ]);
}
function pinWorkflowAfterGoal(commands: LCodeSlashCommand[]): LCodeSlashCommand[] {
    const workflowIndex = commands.findIndex((command) => command.name === "workflow");
    if (workflowIndex < 0 || !commands.some((command) => command.name === "goal"))
        return commands;
    const [workflow] = commands.splice(workflowIndex, 1);
    const goalIndex = commands.findIndex((command) => command.name === "goal");
    commands.splice(goalIndex + 1, 0, workflow!);
    return commands;
}
function listAppProtocolBuiltinSlashCommands(): LCodeSlashCommand[] {
    const sharedBuiltins = APP_PROTOCOL_VISIBLE_BUILTIN_SLASH_COMMAND_NAMES.flatMap((name) => {
        const command = BUILTIN_LCODE_SLASH_COMMAND_HELP_ENTRIES.find((entry) => entry.name === name);
        if (!command)
            return [];
        return [
            {
                description: command.summary,
                inputHint: command.usage,
                name: command.name,
                source: "builtin" as const,
            },
        ];
    });
    return [...sharedBuiltins, ...APP_PROTOCOL_APP_ONLY_BUILTIN_SLASH_COMMANDS];
}
