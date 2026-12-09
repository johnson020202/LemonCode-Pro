const CMD_NUL_REDIRECTION_PATTERN = /([012&]?>>?)[ \t]*(?:"nul"|'nul'|nul)(?![A-Za-z0-9_./\\-])/gi;
export function normalizeCmdNulRedirectionForPosixShell(command: string): string {
  return command.replace(CMD_NUL_REDIRECTION_PATTERN, "$1/dev/null");
}
