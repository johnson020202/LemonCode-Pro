import { createHash, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { ModelConfigRules, ProviderConfigMap, type PersonalProviderConfigRepository, type ProviderConfigLayerSnapshot, type ProviderConfigLayerUpdate } from "@lcode/provider";
import { atomicWritePrivateTextFile, withFileLock } from "@lcode/shared/node";
import { decodeProviderConfigFile, encodeProviderConfigFile } from "./provider-config-file-codec.js";
import { ProviderConfigSnapshotCache } from "./providerConfigSnapshotCache.js";
export interface NodePersonalProviderConfigRepositoryOptions {
  readonly filePath: string;
  readonly importLegacy?: () => Promise<ProviderConfigLayerUpdate | null>;
  readonly onRecovery?: (event: PersonalProviderConfigRecoveryEvent) => void;
  readonly onPollingError?: (error: unknown) => void;
  readonly pollingIntervalMs?: number | false;
}
export interface PersonalProviderConfigRecoveryEvent { readonly error: unknown; }
export class NodePersonalProviderConfigRepository implements PersonalProviderConfigRepository {
  readonly #filePath: string;
  readonly #autoBackupFilePath: string;
  readonly #stateFilePath: string;
  readonly #snapshotCache: ProviderConfigSnapshotCache;
  readonly #importLegacy?: () => Promise<ProviderConfigLayerUpdate | null>;
  readonly #onRecovery?: (event: PersonalProviderConfigRecoveryEvent) => void;
  readonly #onPollingError?: (error: unknown) => void;
  readonly #pollingIntervalMs: number | false;
  readonly #listeners = new Set<(reason: string) => void>();
  #pollingTimer: ReturnType<typeof setTimeout> | null = null;
  #pollingInFlight = false;
  #writeGeneration = 0;
  #observedSaveGenerationsRevision: string | null = null;
  #pollingErrorActive = false;
  #observedRevision: string | null = null;
  #disposed = false;
  constructor(options: NodePersonalProviderConfigRepositoryOptions) {
    if (!options.filePath.trim()) throw new Error("Personal Provider Config filePath 不能为空");
    this.#filePath = options.filePath;
    this.#autoBackupFilePath = `${options.filePath}.auto-backup.json`;
    this.#stateFilePath = `${options.filePath}.runtime.json`;
    this.#snapshotCache = new ProviderConfigSnapshotCache([this.#filePath, this.#stateFilePath]);
    this.#importLegacy = options.importLegacy;
    this.#onRecovery = options.onRecovery;
    this.#onPollingError = options.onPollingError;
    this.#pollingIntervalMs = options.pollingIntervalMs ?? 1_000;
    if (this.#pollingIntervalMs !== false && this.#pollingIntervalMs <= 0) {
      throw new Error("Personal Provider Config pollingIntervalMs 必须大于 0");
    }
  }
  async read(): Promise<ProviderConfigLayerSnapshot> {
    this.#assertNotDisposed();
    try {
      const snapshot = await this.#snapshotCache.read(() => this.#readCurrent(), true);
      this.#observedRevision ??= snapshot.revision;
      return snapshot;
    } catch (error) {
      const snapshot = this.#recoverInvalidFile(error);
      this.#observedRevision ??= snapshot.revision;
      return snapshot;
    } finally {
      this.#ensurePolling();
    }
  }
  async update(
    transform: (current: ProviderConfigLayerSnapshot) => ProviderConfigLayerUpdate,
  ): Promise<ProviderConfigLayerSnapshot> {
    this.#assertNotDisposed();
    try {
      const snapshot = await withFileLock(this.#filePath, async () => {
        const current = await this.#readLocked();
        const next = transform(current);
        const update = Object.freeze({
          providers: next.providers,
          models: next.models,
          providerOrder: next.providerOrder,
          defaultModelSelection: next.defaultModelSelection,
        });
        const committed = await this.#writeLocked(update);
        const savedProviderId = next.savedProviderId?.trim() || undefined;
        const saveGenerations = savedProviderId
          ? Object.freeze({ ...current.saveGenerations, [savedProviderId]: randomUUID(), })
          : current.saveGenerations;
        if (savedProviderId) {
          await writeSaveGenerations(this.#stateFilePath, saveGenerations ?? {});
        }
        const snapshot = snapshotFromUpdate(committed, saveGenerations);
        this.#observedRevision = snapshot.revision;
        this.#observedSaveGenerationsRevision = saveGenerationsRevision(snapshot.saveGenerations);
        return snapshot;
      });
      this.#emit("updated");
      return snapshot;
    } finally {
      this.#ensurePolling();
    }
  }
  onDidChange(listener: (reason: string) => void): () => void {
    this.#assertNotDisposed();
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#snapshotCache.clear();
    if (this.#pollingTimer) clearTimeout(this.#pollingTimer);
    this.#pollingTimer = null;
    this.#listeners.clear();
  }
  async #readCurrent(): Promise<ProviderConfigLayerSnapshot> {
    const [file, saveGenerations] = await Promise.all([ readJsonFileIfExists(this.#filePath), readSaveGenerations(this.#stateFilePath), ]);
    if (file === null && !this.#importLegacy)
      return snapshotFromUpdate(emptyUpdate(), saveGenerations);
    if (file !== null) {
      const update = decodeProviderConfigFile(file.value);
      if (JSON.stringify(file.value) === JSON.stringify(encodeProviderConfigFile(update))) {
        return snapshotFromUpdate(update, saveGenerations);
      }
    }
    return withFileLock(this.#filePath, () => this.#readLocked());
  }
  async #readLocked(): Promise<ProviderConfigLayerSnapshot> {
    const [file, saveGenerations] = await Promise.all([ readJsonFileIfExists(this.#filePath), readSaveGenerations(this.#stateFilePath), ]);
    if (file === null) {
      const imported = await this.#importLegacy?.();
      const update = imported ?? emptyUpdate();
      if (imported) return snapshotFromUpdate(await this.#writeLocked(update), saveGenerations);
      return snapshotFromUpdate(update, saveGenerations);
    }
    const update = decodeProviderConfigFile(file.value);
    const encoded = encodeProviderConfigFile(update);
    if (JSON.stringify(file.value) !== JSON.stringify(encoded)) {
      await this.#writeLocked(update);
      return snapshotFromUpdate(update, saveGenerations);
    }
    return snapshotFromUpdate(update, saveGenerations);
  }
  async #writeLocked(update: ProviderConfigLayerUpdate): Promise<ProviderConfigLayerUpdate> {
    this.#snapshotCache.clear();
    const canonical = decodeProviderConfigFile(encodeProviderConfigFile(update));
    const encoded = encodeProviderConfigFile(canonical);
    const encodedText = JSON.stringify(encoded, null, 2);
    try {
      const previous = await readJsonFileIfExists(this.#filePath);
      if (previous !== null) {
        const previousCanonical = encodeProviderConfigFile(decodeProviderConfigFile(previous.value));
        const previousText = JSON.stringify(previousCanonical, null, 2);
        if (previousText !== encodedText) {
          await atomicWritePrivateTextFile(this.#autoBackupFilePath, previousText);
        }
      }
    } catch {
    }
    await atomicWritePrivateTextFile(this.#filePath, encodedText);
    this.#snapshotCache.clear();
    this.#writeGeneration += 1;
    return canonical;
  }
  #readPollingSnapshot(): Promise<ProviderConfigLayerSnapshot> {
    return this.#snapshotCache.read(() => this.#loadPollingSnapshot());
  }
  async #loadPollingSnapshot(): Promise<ProviderConfigLayerSnapshot> {
    const [file, saveGenerations] = await Promise.all([ readJsonFileIfExists(this.#filePath), readSaveGenerations(this.#stateFilePath), ]);
    if (file === null) return snapshotFromUpdate(emptyUpdate(), saveGenerations);
    return snapshotFromUpdate(decodeProviderConfigFile(file.value), saveGenerations);
  }
  #recoverInvalidFile(error: unknown): ProviderConfigLayerSnapshot {
    this.#reportRecovery({ error });
    return snapshotFromUpdate(emptyUpdate());
  }
  #reportRecovery(event: PersonalProviderConfigRecoveryEvent): void {
    try {
      this.#onRecovery?.(Object.freeze(event));
    } catch {
    }
  }
  #ensurePolling(): void {
    if (
      this.#pollingIntervalMs === false ||
      this.#pollingTimer ||
      this.#pollingInFlight ||
      this.#disposed
    )
      return;
    this.#pollingTimer = setTimeout(() => {
      this.#pollingTimer = null;
      void this.#pollOnce();
    }, this.#pollingIntervalMs);
    this.#pollingTimer.unref?.();
  }
  async #pollOnce(): Promise<void> {
    this.#pollingInFlight = true;
    const writeGeneration = this.#writeGeneration;
    try {
      const snapshot = await this.#readPollingSnapshot();
      const saveGenerationsRevisionValue = saveGenerationsRevision(snapshot.saveGenerations);
      if (
        !this.#disposed &&
        saveGenerationsRevisionValue !== this.#observedSaveGenerationsRevision
      ) {
        this.#observedSaveGenerationsRevision = saveGenerationsRevisionValue;
        this.#emit("save-generation");
      }
      if (writeGeneration !== this.#writeGeneration) return;
      this.#pollingErrorActive = false;
      if (this.#disposed || snapshot.revision === this.#observedRevision) return;
      this.#observedRevision = snapshot.revision;
      this.#emit("poll-changed");
    } catch (error) {
      if (this.#disposed || writeGeneration !== this.#writeGeneration) return;
      if (!this.#pollingErrorActive) {
        this.#pollingErrorActive = true;
        try {
          this.#onPollingError?.(error);
        } catch {
        }
        this.#emit("poll-error");
      }
    } finally {
      this.#pollingInFlight = false;
      this.#ensurePolling();
    }
  }
  #emit(reason: string): void {
    if (this.#disposed) return;
    for (const listener of this.#listeners) listener(reason);
  }
  #assertNotDisposed(): void {
    if (this.#disposed) throw new Error("NodePersonalProviderConfigRepository 已 dispose");
  }
}
export function createNodePersonalProviderConfigRepository(
  options: NodePersonalProviderConfigRepositoryOptions,
): NodePersonalProviderConfigRepository {
  return new NodePersonalProviderConfigRepository(options);
}
export interface PersonalProviderAutoBackupStatus {
  readonly exists: boolean;
  readonly updatedAtMs: number | null;
  readonly providerCount: number;
}
export interface PersonalProviderAutoBackupRestoreResult { readonly restored: boolean; readonly providerCount: number; }
export async function getPersonalProviderAutoBackupStatus(
  filePath: string,
): Promise<PersonalProviderAutoBackupStatus> {
  const backupPath = `${filePath}.auto-backup.json`;
  const file = await readJsonFileIfExists(backupPath).catch(() => null);
  if (file === null) {
    return { exists: false, updatedAtMs: null, providerCount: 0 };
  }
  try {
    const decoded = decodeProviderConfigFile(file.value);
    const info = await stat(backupPath);
    return {
      exists: true,
      updatedAtMs: Number.isFinite(info.mtimeMs) ? Math.round(info.mtimeMs) : null,
      providerCount: decoded.providers.rules().length,
    };
  } catch {
    return { exists: false, updatedAtMs: null, providerCount: 0 };
  }
}
export async function restorePersonalProviderAutoBackup(
  filePath: string,
): Promise<PersonalProviderAutoBackupRestoreResult> {
  const backupPath = `${filePath}.auto-backup.json`;
  return withFileLock(filePath, async () => {
    const backupFile = await readJsonFileIfExists(backupPath);
    if (backupFile === null) {
      return { restored: false, providerCount: 0 };
    }
    const backupCanonical = decodeProviderConfigFile(backupFile.value);
    const backupText = JSON.stringify(encodeProviderConfigFile(backupCanonical), null, 2);
    const currentFile = await readJsonFileIfExists(filePath).catch(() => null);
    if (currentFile !== null) {
      try {
        const currentCanonical = decodeProviderConfigFile(currentFile.value);
        const currentText = JSON.stringify(encodeProviderConfigFile(currentCanonical), null, 2);
        if (currentText !== backupText) {
          await atomicWritePrivateTextFile(backupPath, currentText);
        }
      } catch {
      }
    }
    await atomicWritePrivateTextFile(filePath, backupText);
    return { restored: true, providerCount: backupCanonical.providers.rules().length };
  });
}
async function readJsonFileIfExists(filePath: string): Promise<{ readonly value: unknown } | null> {
  try {
    return { value: JSON.parse(await readFile(filePath, "utf8")) as unknown };
  } catch (error) {
    if (isFileNotFound(error)) return null;
    throw error;
  }
}
function isFileNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}
function emptyUpdate(): ProviderConfigLayerUpdate {
  return Object.freeze({ providers: ProviderConfigMap.empty(), models: ModelConfigRules.empty(), providerOrder: [], });
}
function snapshotFromUpdate(
  update: ProviderConfigLayerUpdate,
  saveGenerations?: Readonly<Record<string, string>>,
): ProviderConfigLayerSnapshot {
  const content = JSON.stringify(encodeProviderConfigFile(update));
  return Object.freeze({
    revision: createHash("sha256").update(content).digest("hex"),
    ...(saveGenerations === undefined ? {} : { saveGenerations }),
    providers: update.providers,
    models: update.models,
    providerOrder: update.providerOrder,
    defaultModelSelection: update.defaultModelSelection,
  });
}
async function readSaveGenerations(filePath: string): Promise<Readonly<Record<string, string>>> {
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as unknown;
    if (!isRecord(parsed) || parsed.schemaVersion !== 1 || !isRecord(parsed.saveGenerations)) {
      return Object.freeze({});
    }
    const entries = Object.entries(parsed.saveGenerations).flatMap(([providerId, generation]) =>
      providerId.trim() && typeof generation === "string" && generation.trim()
        ? [[providerId, generation] as const]
        : [],
    );
    return Object.freeze(Object.fromEntries(entries));
  } catch (error) {
    if (isFileNotFound(error) || error instanceof SyntaxError) return Object.freeze({});
    throw error;
  }
}
async function writeSaveGenerations(
  filePath: string,
  saveGenerations: Readonly<Record<string, string>>,
): Promise<void> {
  await atomicWritePrivateTextFile(
    filePath,
    JSON.stringify({ schemaVersion: 1, saveGenerations }, null, 2),
  );
}
function saveGenerationsRevision(
  saveGenerations: Readonly<Record<string, string>> | undefined,
): string {
  return JSON.stringify(saveGenerations ?? {});
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
