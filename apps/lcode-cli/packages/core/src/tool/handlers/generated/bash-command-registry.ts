export type BashCommandRegistryOption = readonly [readonly string[], 0 | 1];
export type BashCommandRegistryNode = readonly [readonly string[], readonly BashCommandRegistryOption[], number, readonly BashCommandRegistryNode[]];
export const BASH_COMMAND_REGISTRY_VERSION = "turbo-curated-1.0";
export const BASH_COMMAND_REGISTRY_HASH = "lemoncode-pro-curated-registry-v1";
const sub = (names: string[], opts: Array<[string[], 0 | 1]> = [], flags = 0, children: BashCommandRegistryNode[] = []): BashCommandRegistryNode => [names, opts, flags, children];
export const BASH_COMMAND_REGISTRY: Readonly<Record<string, BashCommandRegistryNode>> = {
  "-": sub(["-"], [], 1),
  git: sub(["git"], [[["-C", "--git-dir", "--work-tree"], 1], [["--no-pager", "-p", "--bare"], 0]], 0, [
    sub(["status", "diff", "log", "show", "branch", "tag", "stash", "fetch", "pull", "push", "commit", "add", "checkout", "switch", "restore", "reset", "rebase", "merge", "cherry-pick", "worktree", "remote", "rev-parse", "ls-files", "clean", "clone", "init"]),
  ]),
  gh: sub(["gh"], [[["-R", "--repo"], 1]], 0, [ sub(["pr", "issue", "repo", "release", "run", "workflow", "auth", "api", "gist", "search"]), ]),
  docker: sub(["docker"], [[["-H", "--host", "--context"], 1]], 0, [
    sub(["ps", "images", "run", "exec", "build", "logs", "stop", "rm", "rmi", "pull", "push", "inspect", "network", "volume"]),
    sub(["compose"], [[["-f", "--file", "-p", "--project-name"], 1]], 0, [sub(["up", "down", "ps", "logs", "build", "exec", "restart", "stop"])]),
  ]),
  kubectl: sub(["kubectl"], [[["-n", "--namespace", "--context", "--kubeconfig"], 1]], 0, [ sub(["get", "describe", "logs", "apply", "delete", "exec", "port-forward", "rollout", "config", "top"]), ]),
  cargo: sub(["cargo"], [[["--manifest-path", "--target", "--package", "-p"], 1], [["--release", "--all-targets", "--workspace"], 0]], 0, [ sub(["build", "check", "test", "run", "bench", "clippy", "fmt", "clean", "doc", "add", "update"]), ]),
  pnpm: sub(["pnpm"], [[["-C", "--dir", "--filter", "-F"], 1], [["-r", "--recursive", "--workspace-root"], 0]], 0, [ sub(["install", "add", "remove", "run", "exec", "dlx", "build", "test", "lint", "typecheck", "dev"]), ]),
  npm: sub(["npm"], [[["--prefix", "-w", "--workspace"], 1]], 0, [ sub(["install", "ci", "run", "exec", "test", "build", "publish", "pack", " outdated", "audit"]), ]),
  bun: sub(["bun"], [[["--cwd"], 1]], 0, [sub(["install", "add", "remove", "run", "test", "build", "x"])]),
  yarn: sub(["yarn"], [[["--cwd"], 1]], 0, [sub(["install", "add", "remove", "run", "test", "build"])]),
  go: sub(["go"], [], 0, [sub(["build", "test", "run", "mod", "vet", "fmt", "install", "get", "env"])]),
  adb: sub(["adb"], [[["-s"], 1]], 0, [sub(["devices", "install", "uninstall", "shell", "push", "pull", "logcat", "reverse", "forward"])]),
  gradle: sub(["gradle"], [[["-p", "--project-dir"], 1], [["--no-daemon", "--info", "--stacktrace"], 0]]),
  curl: sub(["curl"], [[["-X", "-H", "-d", "--data", "-o", "-u"], 1], [["-s", "-S", "-f", "-L", "-I", "-k", "-v"], 0]]),
  rg: sub(["rg"], [[["-g", "--glob", "-t", "--type", "-m", "-A", "-B", "-C"], 1], [["-i", "-n", "-l", "-F", "--hidden", "--json"], 0]]),
};
