import type { LCodeApp } from "../app/types.js";
import type { LCodeProtocolAgentDependencies } from "./server-types.js";
export class ProtocolRuntimeResources {
  private stopping = false;
  private readonly apps = new Set<LCodeApp>();
  private closePromise?: Promise<void>;
  constructor(private readonly factory: LCodeProtocolAgentDependencies["createLCodeApp"]) {}
  readonly create: LCodeProtocolAgentDependencies["createLCodeApp"] = async (options) => {
    this.assertServing();
    const app = await this.factory(options);
    const originalClose = app.close?.bind(app);
    let closing: Promise<void> | undefined;
    app.close = () => {
      closing ??= Promise.resolve().then(async () => {
        try {
          await originalClose?.();
        } finally {
          this.apps.delete(app);
        }
      });
      return closing;
    };
    this.apps.add(app);
    if (this.stopping) {
      await this.stopApp(app);
      this.assertServing();
    }
    return app;
  };
  assertServing(): void {
    if (this.stopping) throw new Error("LCode Protocol runtime is stopping");
  }
  close(): Promise<void> {
    this.stopping = true;
    this.closePromise ??= Promise.resolve().then(async () => {
      const results = await Promise.allSettled([...this.apps].map((app) => this.stopApp(app)));
      const errors = results
        .filter((result) => result.status === "rejected")
        .map((result) => result.reason);
      if (errors.length) throw new AggregateError(errors, "Protocol apps shutdown failed");
    });
    return this.closePromise;
  }
  private async stopApp(app: LCodeApp): Promise<void> {
    try {
      app.runtime.beginShutdown();
      app.runtime.stopActiveForegroundExecution?.({ reason: "Protocol runtime stopping" });
    } finally {
      await app.close?.();
    }
  }
}
