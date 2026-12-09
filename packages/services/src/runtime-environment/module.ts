export const runtimeEnvironmentModule = {
  id: "runtime-environment",
  requires: ["shared", "rpc", "services", "worktree"],
  provides: ["runtime-environment-service"],
  publicEntrypoints: ["contract.ts", "node.ts"],
} as const;
