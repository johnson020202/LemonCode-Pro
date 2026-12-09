import { spawn } from "node:child_process";
export function runWorktreeValidation(
  checkoutPath: string,
  command: string,
  onOutput?: (output: string) => Promise<void>,
  env?: Record<string, string>,
): Promise<{ exitCode: number; output: string; outputTruncated: boolean }> {
  const environment: NodeJS.ProcessEnv = {};
  for (const source of [process.env, env ?? {}]) {
    for (const [key, value] of Object.entries(source)) {
      if (process.platform === "win32") {
        const existing = Object.keys(environment).find((name) => name.toLowerCase() === key.toLowerCase());
        if (existing) delete environment[existing];
      }
      environment[key] = value;
    }
  }
  return new Promise((resolve, reject) => {
    const child = spawn(command, { cwd: checkoutPath, env: environment, shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], });
    let output = "";
    let outputTruncated = false;
    let timedOut = false;
    let progress: Promise<void> | undefined;
    let pendingOutput = "";
    let progressError: unknown;
    const append = (chunk: string) => {
      outputTruncated ||= output.length + chunk.length > 64 * 1024;
      output = `${output}${chunk}`.slice(-64 * 1024);
      if (!onOutput || progressError) return;
      pendingOutput = `${pendingOutput}${chunk}`.slice(-64 * 1024);
      if (!progress)
        progress = (async () => {
          while (pendingOutput) {
            const buffered = pendingOutput;
            pendingOutput = "";
            await onOutput(buffered);
          }
        })()
          .catch((error) => {
            progressError = error;
          })
          .finally(() => {
            progress = undefined;
          });
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timeout = setTimeout(() => {
      timedOut = true;
      if (process.platform === "win32" && child.pid) {
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", });
        killer.once("error", () => child.kill("SIGKILL"));
      } else child.kill("SIGKILL");
    }, 300_000);
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("close", async (code) => {
      clearTimeout(timeout);
      await progress;
      if (progressError) {
        reject(progressError);
        return;
      }
      resolve({ exitCode: timedOut ? 124 : (code ?? 1), output, outputTruncated });
    });
  });
}
