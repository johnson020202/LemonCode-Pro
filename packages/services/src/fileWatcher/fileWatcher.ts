import type { Event } from "@lcode/rpc";
import type { FileWatchEvent } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface IFileWatcherService {
  watch(params: { path: string; recursive?: boolean }): Promise<{ id: string }>;
  unwatch(params: { id: string }): Promise<void>;
  disposeAll(): void;
  onDynamicChange(id: string): Event<FileWatchEvent>;
}
export const IFileWatcherService = createServiceDescriptor<IFileWatcherService>(
  ServiceChannels.FileWatcher,
);
