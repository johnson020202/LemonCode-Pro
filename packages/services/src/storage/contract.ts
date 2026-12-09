import type { Event } from "@lcode/rpc";
import type { StorageManagementApi, StorageUsageSnapshot } from "@lcode/shared";
export type { StorageCategoryId, StorageCategoryUsage, StorageCleanRequest, StorageCleanResult, StorageCleanability, StorageEntryUsage, StorageManagementApi, StoragePathError, StorageRootId, StorageRootSpec, StorageRootUsage, StorageScanStatus, StorageUsageSnapshot, StorageVolume, StorageVolumeGroup } from "@lcode/shared";
export interface IStorageService extends StorageManagementApi { onScanProgress: Event<StorageUsageSnapshot>; dispose(): void; }
