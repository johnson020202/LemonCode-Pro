import type { DatabaseSync } from "node:sqlite";
import type { ForkCommitFaultStage } from "./options.js";
export interface SqliteStoreAccess {
  readonly db: DatabaseSync;
  throwBeforeWrite(): void;
  maybeThrowForkCommitFault(stage: ForkCommitFaultStage): void;
}
export type StoreMethods<T> = { [K in keyof T]: OmitThisParameter<T[K]> };
