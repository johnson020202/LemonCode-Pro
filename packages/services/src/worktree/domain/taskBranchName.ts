export function taskBranchName(taskName?: string): string {
  const firstLine = (taskName ?? "").split(/[\r\n]/u, 1)[0] ?? "";
  const normalized = firstLine.normalize("NFKC").replace(/[^\p{L}\p{N}_-]+/gu, "-");
  const name = Array.from(normalized.replace(/-+/gu, "-").replace(/^[-_]+|[-_]+$/gu, ""))
    .slice(0, 24)
    .join("")
    .replace(/[-_]+$/gu, "");
  return `lcode/task-${name || "新会话"}`;
}
